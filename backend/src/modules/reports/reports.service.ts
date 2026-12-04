import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import * as ExcelJS from 'exceljs';
import { AuthUser } from '../../common/auth-user';
import { ScopeService } from '../org/scope.service';
import { toRupees } from '../../common/money';

export interface ReportColumn {
  key: string;
  en: string;
  ur: string;
  type?: 'text' | 'money' | 'number' | 'kg' | 'date';
}
export interface Report {
  title: { en: string; ur: string };
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  totals?: Record<string, number>;
}

export const GROUPS = ['day', 'month', 'zone', 'so', 'distributor', 'product', 'depot'] as const;
export type GroupBy = (typeof GROUPS)[number];

const money = (v: unknown) => toRupees(Number(v ?? 0));
const sum = (rows: Record<string, unknown>[], keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, Math.round(rows.reduce((a, r) => a + Number(r[k] ?? 0), 0) * 1000) / 1000]));

@Injectable()
export class ReportsService {
  constructor(
    private readonly ds: DataSource,
    private readonly scope: ScopeService,
  ) {}

  private scoped<T extends object>(qb: SelectQueryBuilder<T>, user: AuthUser, alias = 'd') {
    const c = this.scope.distributorCondition(user, alias);
    if (c) qb.andWhere(c.sql, c.params);
    if (user.scope === 'depot') qb.andWhere('x.depot_id = :myDepot', { myDepot: user.depotId });
    return qb;
  }

  /** Primary sales (company -> distributor) from dispatched invoices, in cartons, KG and Rs. */
  async primarySales(from: string, to: string, groupBy: GroupBy, user: AuthUser): Promise<Report> {
    const keys: Record<GroupBy, [string, string, string]> = {
      day: [`x.dispatch_date::text`, `x.dispatch_date::text`, `x.dispatch_date::text`],
      month: [`to_char(x.dispatch_date, 'YYYY-MM')`, `to_char(x.dispatch_date, 'YYYY-MM')`, `to_char(x.dispatch_date, 'YYYY-MM')`],
      zone: ['z.id::text', 'z.name_en', `coalesce(z.name_ur, z.name_en)`],
      so: [`coalesce(so.id::text, '-')`, `coalesce(so.full_name, '(no SO)')`, `coalesce(so.full_name_ur, so.full_name, '(no SO)')`],
      distributor: ['d.id::text', `d.code || ' ' || d.business_name`, `d.code || ' ' || coalesce(d.business_name_ur, d.business_name)`],
      product: ['p.id::text', `p.code || ' ' || p.name_en`, `p.code || ' ' || coalesce(p.name_ur, p.name_en)`],
      depot: ['dep.id::text', 'dep.name_en', 'coalesce(dep.name_ur, dep.name_en)'],
    };
    const [k, en, ur] = keys[groupBy];
    const qb = this.ds
      .createQueryBuilder()
      .from('dispatch_lines', 'dl')
      .innerJoin('dispatches', 'x', 'x.id = dl.dispatch_id')
      .innerJoin('products', 'p', 'p.id = dl.product_id')
      .innerJoin('distributors', 'd', 'd.id = x.distributor_id')
      .innerJoin('zones', 'z', 'z.id = d.zone_id')
      .innerJoin('depots', 'dep', 'dep.id = x.depot_id')
      .leftJoin('users', 'so', 'so.id = d.so_user_id')
      .select(`${k}`, 'key')
      .addSelect(`${en}`, 'label')
      .addSelect(`${ur}`, 'label_ur')
      .addSelect('COUNT(DISTINCT x.id)', 'invoices')
      .addSelect('SUM(dl.qty_outer)', 'outer')
      .addSelect('ROUND(SUM(dl.qty_outer * p.inner_per_outer * p.inner_weight_g) / 1000, 3)', 'kg')
      .addSelect('SUM(dl.gross)', 'gross')
      .addSelect('SUM(dl.discount)', 'discount')
      .addSelect('SUM(dl.net)', 'net')
      .where('x.dispatch_date BETWEEN :from AND :to', { from, to })
      .groupBy(`${k}`)
      .addGroupBy(`${en}`)
      .addGroupBy(`${ur}`)
      .orderBy(groupBy === 'day' || groupBy === 'month' ? 'key' : 'net', groupBy === 'day' || groupBy === 'month' ? 'ASC' : 'DESC');
    this.scoped(qb, user);
    const raw = await qb.getRawMany();
    const rows = raw.map((r) => ({
      label: r.label,
      labelUr: r.label_ur,
      invoices: Number(r.invoices),
      outer: Number(r.outer),
      kg: Number(r.kg),
      gross: money(r.gross),
      discount: money(r.discount),
      net: money(r.net),
    }));
    return {
      title: { en: `Primary sales ${from} to ${to}`, ur: `پرائمری سیلز ${from} تا ${to}` },
      columns: [
        { key: 'label', en: groupBy, ur: groupBy },
        { key: 'invoices', en: 'Invoices', ur: 'انوائس', type: 'number' },
        { key: 'outer', en: 'Cartons/Bags', ur: 'کارٹن/بیگ', type: 'number' },
        { key: 'kg', en: 'KG', ur: 'کلو', type: 'kg' },
        { key: 'gross', en: 'Gross', ur: 'کل رقم', type: 'money' },
        { key: 'discount', en: 'Schemes', ur: 'اسکیمیں', type: 'money' },
        { key: 'net', en: 'Net', ur: 'خالص', type: 'money' },
      ],
      rows,
      totals: sum(rows, ['invoices', 'outer', 'kg', 'gross', 'discount', 'net']),
    };
  }

  /** Distributor balances with credit limit, over-limit and overdue amounts (SRS 6.6). */
  async receivables(user: AuthUser): Promise<Report> {
    const qb = this.ds
      .createQueryBuilder()
      .from('distributors', 'd')
      .innerJoin('zones', 'z', 'z.id = d.zone_id')
      .select(['d.id AS id', 'd.code AS code', 'd.business_name AS name', 'd.business_name_ur AS name_ur', 'z.name_en AS zone'])
      .addSelect(['d.credit_mode AS credit_mode', 'd.credit_limit AS credit_limit', 'd.credit_days AS credit_days'])
      .addSelect(`(SELECT COALESCE(SUM(e.debit - e.credit), 0) FROM ledger_entries e WHERE e.account_type = 'distributor' AND e.account_id = d.id)`, 'balance')
      .addSelect(
        `(SELECT COALESCE(SUM(e.debit), 0) FROM ledger_entries e WHERE e.account_type = 'distributor' AND e.account_id = d.id
           AND d.credit_days IS NOT NULL AND e.entry_date > CURRENT_DATE - d.credit_days)`,
        'recent_debits',
      )
      .addSelect(`(SELECT COALESCE(SUM(o.net - o.dispatched_net), 0) FROM primary_orders o WHERE o.distributor_id = d.id AND o.status IN ('submitted','ready','part_dispatched'))`, 'open_orders')
      .addSelect(`(SELECT MAX(p.payment_date) FROM payments p WHERE p.distributor_id = d.id AND p.status IN ('verified','cleared'))`, 'last_payment')
      .addSelect(`(SELECT COUNT(*) FROM payments p WHERE p.distributor_id = d.id AND p.status = 'bounced')`, 'bounced')
      .where(`d.status <> 'closed'`)
      .orderBy('balance', 'DESC');
    const c = this.scope.distributorCondition(user, 'd');
    if (c) qb.andWhere(c.sql, c.params);
    const raw = await qb.getRawMany();
    const rows = raw.map((r) => {
      const balance = Number(r.balance);
      const exposure = balance + Number(r.open_orders);
      const over = r.credit_mode === 'off' ? 0 : Math.max(0, exposure - Number(r.credit_limit));
      const overdue = r.credit_days === null ? 0 : Math.max(0, balance - Number(r.recent_debits));
      return {
        code: r.code,
        name: r.name,
        nameUr: r.name_ur,
        zone: r.zone,
        balance: money(balance),
        openOrders: money(r.open_orders),
        creditLimit: r.credit_mode === 'off' ? null : money(r.credit_limit),
        overLimit: money(over),
        overdue: money(overdue),
        lastPayment: r.last_payment,
        bounced: Number(r.bounced),
      };
    });
    return {
      title: { en: 'Distributor balances and credit', ur: 'ڈسٹری بیوٹر بیلنس اور کریڈٹ' },
      columns: [
        { key: 'code', en: 'Code', ur: 'کوڈ' },
        { key: 'name', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'zone', en: 'Zone', ur: 'زون' },
        { key: 'balance', en: 'Balance', ur: 'بیلنس', type: 'money' },
        { key: 'openOrders', en: 'Open orders', ur: 'زیرِ عمل آرڈر', type: 'money' },
        { key: 'creditLimit', en: 'Credit limit', ur: 'کریڈٹ لمٹ', type: 'money' },
        { key: 'overLimit', en: 'Over limit', ur: 'لمٹ سے زائد', type: 'money' },
        { key: 'overdue', en: 'Overdue', ur: 'واجب الادا', type: 'money' },
        { key: 'lastPayment', en: 'Last payment', ur: 'آخری ادائیگی', type: 'date' },
        { key: 'bounced', en: 'Bounced cheques', ur: 'باؤنس چیک', type: 'number' },
      ],
      rows,
      totals: sum(rows, ['balance', 'openOrders', 'overLimit', 'overdue']),
    };
  }

  /** Payments received in a period by method (verified/cleared only). */
  async collections(from: string, to: string, user: AuthUser): Promise<Report> {
    const qb = this.ds
      .createQueryBuilder()
      .from('payments', 'p')
      .innerJoin('distributors', 'd', 'd.id = p.distributor_id')
      .select('p.method', 'method')
      .addSelect('COUNT(*)', 'count')
      .addSelect('SUM(p.amount)', 'amount')
      .where(`p.status IN ('verified','cleared') AND p.payment_date BETWEEN :from AND :to`, { from, to })
      .groupBy('p.method')
      .orderBy('amount', 'DESC');
    const c = this.scope.distributorCondition(user, 'd');
    if (c) qb.andWhere(c.sql, c.params);
    const rows = (await qb.getRawMany()).map((r) => ({ method: r.method, count: Number(r.count), amount: money(r.amount) }));
    return {
      title: { en: `Collections ${from} to ${to}`, ur: `وصولیاں ${from} تا ${to}` },
      columns: [
        { key: 'method', en: 'Method', ur: 'طریقہ' },
        { key: 'count', en: 'Payments', ur: 'ادائیگیاں', type: 'number' },
        { key: 'amount', en: 'Amount', ur: 'رقم', type: 'money' },
      ],
      rows,
      totals: sum(rows, ['count', 'amount']),
    };
  }

  /** Stock on the road: transfers and dispatches not yet confirmed. */
  async inTransit(user: AuthUser): Promise<Report> {
    const params: unknown[] = [];
    let dispatchScope = '';
    const c = this.scope.distributorCondition(user, 'd');
    if (c) {
      let sql = c.sql;
      for (const [k, v] of Object.entries(c.params)) {
        params.push(v);
        sql = sql.replace(`:${k}`, `$${params.length}`);
      }
      dispatchScope = `AND ${sql}`;
    }
    const depotOnly = user.scope === 'depot' ? (params.push(user.depotId), `$${params.length}`) : null;
    const rows = await this.ds.query(
      `SELECT 'transfer' AS kind, t.transfer_no AS doc_no, f.name_en AS "from", tt.name_en AS "to", t.sent_at::date AS sent,
              (CURRENT_DATE - t.sent_at::date) AS days
         FROM transfers t JOIN depots f ON f.id = t.from_depot_id JOIN depots tt ON tt.id = t.to_depot_id
        WHERE t.status = 'in_transit' ${user.scope === 'all' ? '' : depotOnly ? `AND (t.from_depot_id = ${depotOnly} OR t.to_depot_id = ${depotOnly})` : 'AND FALSE'}
       UNION ALL
       SELECT 'dispatch', x.invoice_no, dep.name_en, d.code || ' ' || d.business_name, x.dispatch_date, (CURRENT_DATE - x.dispatch_date)
         FROM dispatches x JOIN depots dep ON dep.id = x.depot_id JOIN distributors d ON d.id = x.distributor_id
        WHERE x.status = 'dispatched' ${dispatchScope} ${depotOnly ? `AND x.depot_id = ${depotOnly}` : ''}
       ORDER BY days DESC`,
      params,
    );
    return {
      title: { en: 'Stock in transit', ur: 'راستے میں اسٹاک' },
      columns: [
        { key: 'kind', en: 'Type', ur: 'قسم' },
        { key: 'doc_no', en: 'Document', ur: 'دستاویز' },
        { key: 'from', en: 'From', ur: 'سے' },
        { key: 'to', en: 'To', ur: 'تک' },
        { key: 'sent', en: 'Sent', ur: 'روانگی', type: 'date' },
        { key: 'days', en: 'Days', ur: 'دن', type: 'number' },
      ],
      rows: rows.map((r: any) => ({ ...r, days: Number(r.days) })),
    };
  }

  async toXlsx(report: Report, lang: 'en' | 'ur'): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Report', { views: [{ rightToLeft: lang === 'ur' }] });
    ws.addRow([report.title[lang]]).font = { bold: true, size: 14 };
    ws.addRow([]);
    ws.addRow(report.columns.map((c) => c[lang])).font = { bold: true };
    for (const r of report.rows) ws.addRow(report.columns.map((c) => r[c.key] ?? ''));
    if (report.totals) ws.addRow(report.columns.map((c, i) => (i === 0 ? (lang === 'ur' ? 'کل' : 'Total') : report.totals![c.key] ?? ''))).font = { bold: true };
    report.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.type ? 16 : 30;
      if (c.type === 'money') col.numFmt = '#,##0.00';
      if (c.type === 'kg') col.numFmt = '#,##0.000';
    });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
