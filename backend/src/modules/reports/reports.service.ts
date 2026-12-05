import { Injectable } from '@nestjs/common';
import { DataSource, SelectQueryBuilder } from 'typeorm';
import * as ExcelJS from 'exceljs';
import { AuthUser } from '../../common/auth-user';
import { ScopeService } from '../org/scope.service';
import { toRupees } from '../../common/money';
import { PK_DATE, SECONDARY_EVENTS } from '../control/sales-sql';
import { TargetsService } from '../control/targets.service';
import { TargetLevel } from '../control/control.entities';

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
export const SECONDARY_GROUPS = ['day', 'zone', 'distributor', 'salesman', 'route', 'shop'] as const;
export type SecondaryGroup = (typeof SECONDARY_GROUPS)[number];

const money = (v: unknown) => toRupees(Number(v ?? 0));
const sum = (rows: Record<string, unknown>[], keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, Math.round(rows.reduce((a, r) => a + Number(r[k] ?? 0), 0) * 1000) / 1000]));

@Injectable()
export class ReportsService {
  constructor(
    private readonly ds: DataSource,
    private readonly scope: ScopeService,
    private readonly targets: TargetsService,
  ) {}

  /** Distributor ids the user can see, for raw SQL reports. */
  private async ids(user: AuthUser) {
    const qb = this.ds.createQueryBuilder().from('distributors', 'd').select('d.id', 'id');
    const c = this.scope.distributorCondition(user, 'd');
    if (c) qb.where(c.sql, c.params);
    return (await qb.getRawMany<{ id: string }>()).map((r) => r.id);
  }

  /** Secondary sales (distributor -> shops): van sales and delivered bookings, in KG and Rs (SRS 10.3). */
  async secondarySales(from: string, to: string, groupBy: SecondaryGroup, user: AuthUser): Promise<Report> {
    const keys: Record<SecondaryGroup, [string, string, string]> = {
      day: ['e.day::text', 'e.day::text', 'e.day::text'],
      distributor: ['d.id::text', `d.code || ' ' || d.business_name`, `d.code || ' ' || coalesce(d.business_name_ur, d.business_name)`],
      salesman: [`coalesce(u.id::text,'-')`, `coalesce(u.full_name,'-')`, `coalesce(u.full_name_ur, u.full_name, '-')`],
      route: [`coalesce(r.id::text,'-')`, `coalesce(r.code || ' ' || r.name_en, '(no route)')`, `coalesce(r.code || ' ' || coalesce(r.name_ur, r.name_en), '(no route)')`],
      shop: ['s.id::text', `s.code || ' ' || s.shop_name`, `s.code || ' ' || coalesce(s.shop_name_ur, s.shop_name)`],
      zone: ['z.id::text', 'z.name_en', 'coalesce(z.name_ur, z.name_en)'],
    };
    const [k, en, ur] = keys[groupBy];
    const raw = await this.ds.query(
      `SELECT ${k} AS key, ${en} AS label, ${ur} AS label_ur, COUNT(DISTINCT e.bill_id) AS bills, COUNT(DISTINCT e.shop_id) AS shops,
              ROUND(SUM(e.kg)::numeric, 3) AS kg, SUM(e.amount) AS amount,
              SUM(CASE WHEN e.kind = 'van_sale' THEN e.amount ELSE 0 END) AS van, SUM(CASE WHEN e.kind = 'delivery' THEN e.amount ELSE 0 END) AS delivered
         FROM (${SECONDARY_EVENTS}) e JOIN distributors d ON d.id = e.distributor_id JOIN zones z ON z.id = d.zone_id
         LEFT JOIN users u ON u.id = e.salesman_user_id LEFT JOIN routes r ON r.id = e.route_id JOIN shops s ON s.id = e.shop_id
        WHERE e.day BETWEEN $1 AND $2 AND e.distributor_id = ANY($3)
        GROUP BY 1, 2, 3 ORDER BY ${groupBy === 'day' ? '1' : 'SUM(e.amount) DESC'}`,
      [from, to, await this.ids(user)],
    );
    const rows = raw.map((r: any) => ({ label: r.label, labelUr: r.label_ur, bills: Number(r.bills), shops: Number(r.shops), kg: Number(r.kg), van: money(r.van), delivered: money(r.delivered), amount: money(r.amount) }));
    return {
      title: { en: `Secondary sales ${from} to ${to}`, ur: `سیکنڈری سیلز ${from} تا ${to}` },
      columns: [
        { key: 'label', en: groupBy, ur: groupBy },
        { key: 'bills', en: 'Bills', ur: 'بل', type: 'number' },
        { key: 'shops', en: 'Shops', ur: 'دکانیں', type: 'number' },
        { key: 'kg', en: 'KG', ur: 'کلو', type: 'kg' },
        { key: 'van', en: 'Van sales', ur: 'وین سیل', type: 'money' },
        { key: 'delivered', en: 'Deliveries', ur: 'ڈیلیوری', type: 'money' },
        { key: 'amount', en: 'Total', ur: 'کل', type: 'money' },
      ],
      rows,
      totals: sum(rows, ['bills', 'kg', 'van', 'delivered', 'amount']),
    };
  }

  /** Shop balances with ageing: the unpaid part of each balance is aged from the newest bills back (oldest paid first). */
  async shopAgeing(user: AuthUser): Promise<Report> {
    const raw = await this.ds.query(
      `WITH bal AS (SELECT account_id, SUM(debit - credit) AS bal FROM ledger_entries WHERE account_type = 'shop' GROUP BY 1 HAVING SUM(debit - credit) > 0),
            deb AS (SELECT e.account_id, e.entry_date, e.debit, b.bal,
                           SUM(e.debit) OVER (PARTITION BY e.account_id ORDER BY e.entry_date DESC, e.id DESC) AS run
                      FROM ledger_entries e JOIN bal b ON b.account_id = e.account_id WHERE e.account_type = 'shop' AND e.debit > 0),
            part AS (SELECT account_id, CURRENT_DATE - entry_date AS age, GREATEST(0, LEAST(debit, bal - (run - debit))) AS owed FROM deb)
       SELECT s.code, s.shop_name, s.shop_name_ur, d.code AS dist, r.code AS route, b.bal,
              SUM(p.owed) FILTER (WHERE p.age <= 15) AS a15, SUM(p.owed) FILTER (WHERE p.age BETWEEN 16 AND 30) AS a30,
              SUM(p.owed) FILTER (WHERE p.age BETWEEN 31 AND 60) AS a60, SUM(p.owed) FILTER (WHERE p.age > 60) AS a61
         FROM bal b JOIN shops s ON s.id = b.account_id JOIN distributors d ON d.id = s.distributor_id LEFT JOIN routes r ON r.id = s.route_id
         LEFT JOIN part p ON p.account_id = b.account_id
        WHERE s.distributor_id = ANY($1)
        GROUP BY s.code, s.shop_name, s.shop_name_ur, d.code, r.code, b.bal ORDER BY b.bal DESC`,
      [await this.ids(user)],
    );
    const rows = raw.map((r: any) => ({
      label: `${r.code} ${r.shop_name}`, labelUr: `${r.code} ${r.shop_name_ur ?? r.shop_name}`, distributor: r.dist, route: r.route ?? '',
      balance: money(r.bal), d15: money(r.a15), d30: money(r.a30), d60: money(r.a60), d61: money(r.a61),
    }));
    return {
      title: { en: 'Shop balances and ageing', ur: 'دکانوں کے بیلنس اور مدت' },
      columns: [
        { key: 'label', en: 'Shop', ur: 'دکان' },
        { key: 'distributor', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'route', en: 'Route', ur: 'روٹ' },
        { key: 'balance', en: 'Balance', ur: 'بیلنس', type: 'money' },
        { key: 'd15', en: '0–15 days', ur: '0–15 دن', type: 'money' },
        { key: 'd30', en: '16–30 days', ur: '16–30 دن', type: 'money' },
        { key: 'd60', en: '31–60 days', ur: '31–60 دن', type: 'money' },
        { key: 'd61', en: '60+ days', ur: '60+ دن', type: 'money' },
      ],
      rows,
      totals: sum(rows, ['balance', 'd15', 'd30', 'd60', 'd61']),
    };
  }

  /** Field work per salesman: days, visits, productive calls, off-route, no-sale, new shops (SRS 10.3). */
  async fieldActivity(from: string, to: string, user: AuthUser): Promise<Report> {
    const raw = await this.ds.query(
      `SELECT u.full_name AS name, u.full_name_ur AS name_ur, d.code AS dist,
              (SELECT COUNT(*) FROM salesman_days sd WHERE sd.salesman_user_id = u.id AND sd.day_date BETWEEN $1 AND $2) AS days,
              COUNT(v.id) AS visits, COUNT(v.id) FILTER (WHERE v.outcome IN ('sale','booking','delivery')) AS productive,
              COUNT(v.id) FILTER (WHERE v.outcome = 'no_sale') AS no_sale, COUNT(v.id) FILTER (WHERE v.off_route) AS off_route,
              (SELECT COUNT(*) FROM sync_events se WHERE se.user_id = u.id AND se.type = 'shop' AND se.status = 'ok' AND ${PK_DATE('se.received_at')} BETWEEN $1 AND $2) AS new_shops
         FROM users u JOIN roles ro ON ro.id = u.role_id JOIN distributors d ON d.id = u.distributor_id
         LEFT JOIN visits v ON v.salesman_user_id = u.id AND ${PK_DATE('v.visited_at')} BETWEEN $1 AND $2
        WHERE ro.code = 'salesman' AND u.distributor_id = ANY($3)
        GROUP BY u.id, u.full_name, u.full_name_ur, d.code ORDER BY d.code, u.full_name`,
      [from, to, await this.ids(user)],
    );
    const rows = raw.map((r: any) => {
      const visits = Number(r.visits);
      const productive = Number(r.productive);
      return {
        label: r.name, labelUr: r.name_ur ?? r.name, distributor: r.dist, days: Number(r.days), visits, productive,
        productivePct: visits ? Math.round((productive * 1000) / visits) / 10 : 0, noSale: Number(r.no_sale), offRoute: Number(r.off_route), newShops: Number(r.new_shops),
      };
    });
    return {
      title: { en: `Field activity ${from} to ${to}`, ur: `فیلڈ سرگرمی ${from} تا ${to}` },
      columns: [
        { key: 'label', en: 'Salesman', ur: 'سیلز مین' },
        { key: 'distributor', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'days', en: 'Days', ur: 'دن', type: 'number' },
        { key: 'visits', en: 'Visits', ur: 'دورے', type: 'number' },
        { key: 'productive', en: 'Productive', ur: 'کامیاب', type: 'number' },
        { key: 'productivePct', en: 'Productive %', ur: 'کامیاب %', type: 'number' },
        { key: 'noSale', en: 'No sale', ur: 'فروخت نہیں', type: 'number' },
        { key: 'offRoute', en: 'Off route', ur: 'روٹ سے باہر', type: 'number' },
        { key: 'newShops', en: 'New shops', ur: 'نئی دکانیں', type: 'number' },
      ],
      rows,
      totals: sum(rows, ['days', 'visits', 'productive', 'noSale', 'offRoute', 'newShops']),
    };
  }

  /** Bookings against what was delivered (SRS 8.4 report). */
  async bookedVsDelivered(from: string, to: string, user: AuthUser): Promise<Report> {
    const raw = await this.ds.query(
      `SELECT u.full_name AS name, u.full_name_ur AS name_ur, d.code AS dist, COUNT(*) AS bookings, SUM(b.net) AS booked,
              SUM(COALESCE(b.delivered_net, 0)) AS delivered, COUNT(*) FILTER (WHERE b.status = 'part_delivered') AS short,
              COUNT(*) FILTER (WHERE b.status = 'refused') AS refused, COUNT(*) FILTER (WHERE b.status = 'booked') AS pending
         FROM shop_bills b JOIN users u ON u.id = b.salesman_user_id JOIN distributors d ON d.id = b.distributor_id
        WHERE b.kind = 'booking' AND ${PK_DATE('b.bill_at')} BETWEEN $1 AND $2 AND b.distributor_id = ANY($3)
        GROUP BY u.id, u.full_name, u.full_name_ur, d.code ORDER BY d.code, u.full_name`,
      [from, to, await this.ids(user)],
    );
    const rows = raw.map((r: any) => {
      const booked = money(r.booked);
      const delivered = money(r.delivered);
      return {
        label: r.name, labelUr: r.name_ur ?? r.name, distributor: r.dist, bookings: Number(r.bookings), booked, delivered,
        deliveredPct: booked ? Math.round((delivered * 1000) / booked) / 10 : 0, short: Number(r.short), refused: Number(r.refused), pending: Number(r.pending),
      };
    });
    return {
      title: { en: `Booked vs delivered ${from} to ${to}`, ur: `بکنگ بمقابلہ ڈیلیوری ${from} تا ${to}` },
      columns: [
        { key: 'label', en: 'Salesman', ur: 'سیلز مین' },
        { key: 'distributor', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'bookings', en: 'Bookings', ur: 'بکنگ', type: 'number' },
        { key: 'booked', en: 'Booked', ur: 'بک شدہ', type: 'money' },
        { key: 'delivered', en: 'Delivered', ur: 'ڈیلیور', type: 'money' },
        { key: 'deliveredPct', en: 'Delivered %', ur: 'ڈیلیور %', type: 'number' },
        { key: 'short', en: 'Short', ur: 'کم', type: 'number' },
        { key: 'refused', en: 'Refused', ur: 'انکار', type: 'number' },
        { key: 'pending', en: 'Not delivered yet', ur: 'ابھی ڈیلیور نہیں', type: 'number' },
      ],
      rows,
      totals: sum(rows, ['bookings', 'booked', 'delivered', 'short', 'refused', 'pending']),
    };
  }

  /** Day closing differences and days still waiting to be settled. */
  async dayClosing(from: string, to: string, user: AuthUser): Promise<Report> {
    const raw = await this.ds.query(
      `SELECT sd.day_date::text AS date, u.full_name AS name, u.full_name_ur AS name_ur, d.code AS dist, sd.status, sd.opening_remarks AS remarks,
              sd.expected_cash, sd.received_cash, sd.cash_diff,
              COALESCE((SELECT SUM((x->>'value')::bigint) FROM jsonb_array_elements(COALESCE(sd.stock_diff, '[]'::jsonb)) x), 0) AS stock_value
         FROM salesman_days sd JOIN users u ON u.id = sd.salesman_user_id JOIN distributors d ON d.id = sd.distributor_id
        WHERE (sd.day_date BETWEEN $1 AND $2 OR sd.status <> 'closed') AND sd.distributor_id = ANY($3)
        ORDER BY sd.day_date DESC, d.code, u.full_name`,
      [from, to, await this.ids(user)],
    );
    const rows = raw.map((r: any) => ({
      label: r.date, labelUr: r.date, salesman: r.name, distributor: r.dist, status: r.status, remarks: r.remarks ?? '',
      expectedCash: money(r.expected_cash), receivedCash: money(r.received_cash), cashDiff: money(r.cash_diff), stockShort: money(r.stock_value),
    }));
    return {
      title: { en: `Day closing ${from} to ${to}`, ur: `دن کا اختتام ${from} تا ${to}` },
      columns: [
        { key: 'label', en: 'Date', ur: 'تاریخ', type: 'date' },
        { key: 'salesman', en: 'Salesman', ur: 'سیلز مین' },
        { key: 'distributor', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'status', en: 'Status', ur: 'حالت' },
        { key: 'expectedCash', en: 'Cash expected', ur: 'متوقع نقد', type: 'money' },
        { key: 'receivedCash', en: 'Cash received', ur: 'وصول نقد', type: 'money' },
        { key: 'cashDiff', en: 'Cash difference', ur: 'نقد فرق', type: 'money' },
        { key: 'stockShort', en: 'Stock short (Rs)', ur: 'اسٹاک کمی (روپے)', type: 'money' },
        { key: 'remarks', en: 'Remarks', ur: 'وجہ' },
      ],
      rows,
      totals: sum(rows, ['expectedCash', 'receivedCash', 'cashDiff', 'stockShort']),
    };
  }

  /** The three discount types on shop bills by distributor, with ZM/SO discounts by status (SRS 10.3). */
  async discounts(from: string, to: string, user: AuthUser): Promise<Report> {
    const raw = await this.ds.query(
      `SELECT d.code, d.business_name AS name, d.business_name_ur AS name_ur,
              SUM(x.amount) FILTER (WHERE x.type = 'scheme') AS scheme,
              SUM(x.amount) FILTER (WHERE x.type = 'zm_so' AND x.status IN ('confirmed','applied')) AS zm_so_ok,
              SUM(x.amount) FILTER (WHERE x.type = 'zm_so' AND x.status = 'pending') AS zm_so_pending,
              SUM(x.amount) FILTER (WHERE x.type = 'zm_so' AND x.status = 'rejected') AS zm_so_rejected,
              SUM(x.amount) FILTER (WHERE x.type = 'zm_so' AND x.claim_id IS NOT NULL) AS zm_so_claimed,
              SUM(x.amount) FILTER (WHERE x.type = 'distributor') AS dist
         FROM bill_discounts x JOIN shop_bills b ON b.id = x.bill_id JOIN distributors d ON d.id = b.distributor_id
        WHERE ${PK_DATE('b.bill_at')} BETWEEN $1 AND $2 AND b.distributor_id = ANY($3)
        GROUP BY d.code, d.business_name, d.business_name_ur ORDER BY d.code`,
      [from, to, await this.ids(user)],
    );
    const rows = raw.map((r: any) => ({
      label: `${r.code} ${r.name}`, labelUr: `${r.code} ${r.name_ur ?? r.name}`, scheme: money(r.scheme), zmSoConfirmed: money(r.zm_so_ok),
      zmSoPending: money(r.zm_so_pending), zmSoRejected: money(r.zm_so_rejected), zmSoClaimed: money(r.zm_so_claimed), distributor: money(r.dist),
    }));
    return {
      title: { en: `Discounts ${from} to ${to}`, ur: `رعایتیں ${from} تا ${to}` },
      columns: [
        { key: 'label', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'scheme', en: 'Company schemes', ur: 'کمپنی اسکیمیں', type: 'money' },
        { key: 'zmSoConfirmed', en: 'ZM/SO confirmed', ur: 'ZM/SO تصدیق شدہ', type: 'money' },
        { key: 'zmSoPending', en: 'ZM/SO waiting', ur: 'ZM/SO منتظر', type: 'money' },
        { key: 'zmSoRejected', en: 'ZM/SO rejected', ur: 'ZM/SO مسترد', type: 'money' },
        { key: 'zmSoClaimed', en: 'ZM/SO claimed', ur: 'ZM/SO کلیم شدہ', type: 'money' },
        { key: 'distributor', en: 'Distributor discount', ur: 'ڈسٹری بیوٹر رعایت', type: 'money' },
      ],
      rows,
      totals: sum(rows, ['scheme', 'zmSoConfirmed', 'zmSoPending', 'zmSoRejected', 'zmSoClaimed', 'distributor']),
    };
  }

  /** Shop returns by product and reason (SRS 10.3). */
  async returns(from: string, to: string, user: AuthUser): Promise<Report> {
    const raw = await this.ds.query(
      `SELECT p.code, p.name_en, p.name_ur, l->>'reason' AS reason, SUM((l->>'qtyInner')::int) AS qty,
              ROUND(SUM((l->>'qtyInner')::int * p.inner_weight_g) / 1000.0, 3) AS kg, COUNT(DISTINCT r.id) AS docs, COUNT(DISTINCT r.distributor_id) AS dists
         FROM shop_returns r CROSS JOIN LATERAL jsonb_array_elements(r.lines) l JOIN products p ON p.id = (l->>'productId')::uuid
        WHERE ${PK_DATE('r.returned_at')} BETWEEN $1 AND $2 AND r.distributor_id = ANY($3)
        GROUP BY p.code, p.name_en, p.name_ur, l->>'reason' ORDER BY p.code, 4`,
      [from, to, await this.ids(user)],
    );
    const rows = raw.map((r: any) => ({ label: `${r.code} ${r.name_en}`, labelUr: `${r.code} ${r.name_ur ?? r.name_en}`, reason: r.reason, qty: Number(r.qty), kg: Number(r.kg), returns: Number(r.docs), distributors: Number(r.dists) }));
    return {
      title: { en: `Shop returns ${from} to ${to}`, ur: `دکانوں سے واپسی ${from} تا ${to}` },
      columns: [
        { key: 'label', en: 'Product', ur: 'پروڈکٹ' },
        { key: 'reason', en: 'Reason', ur: 'وجہ' },
        { key: 'qty', en: 'Packs/sachets', ur: 'پیک/ساشے', type: 'number' },
        { key: 'kg', en: 'KG', ur: 'کلو', type: 'kg' },
        { key: 'returns', en: 'Returns', ur: 'واپسیاں', type: 'number' },
        { key: 'distributors', en: 'Distributors', ur: 'ڈسٹری بیوٹر', type: 'number' },
      ],
      rows,
      totals: sum(rows, ['qty', 'kg', 'returns']),
    };
  }

  /** Target achievement and ranking for one level, for Excel. */
  async targetsReport(month: string, level: TargetLevel, user: AuthUser): Promise<Report> {
    const a = await this.targets.achievement(month, level, user);
    const rows = [...a.rows].sort((x, y) => x.rank - y.rank).map((r) => ({ ...r, label: `${r.code} ${r.name}`, labelUr: `${r.code} ${r.nameUr ?? r.name}` }));
    return {
      title: { en: `Targets ${month} (${level})`, ur: `ٹارگٹ ${month}` },
      columns: [
        { key: 'rank', en: 'Rank', ur: 'درجہ', type: 'number' },
        { key: 'label', en: level, ur: level },
        { key: 'targetKg', en: 'Target KG', ur: 'ٹارگٹ کلو', type: 'kg' },
        { key: 'achievedKg', en: 'Achieved KG', ur: 'حاصل کلو', type: 'kg' },
        { key: 'pctKg', en: '% KG', ur: '% کلو', type: 'number' },
        { key: 'targetAmount', en: 'Target Rs', ur: 'ٹارگٹ روپے', type: 'money' },
        { key: 'achievedAmount', en: 'Achieved Rs', ur: 'حاصل روپے', type: 'money' },
        { key: 'requiredKgPerDay', en: 'KG needed per day', ur: 'روزانہ درکار کلو', type: 'kg' },
      ],
      rows,
      totals: sum(rows, ['targetKg', 'achievedKg', 'targetAmount', 'achievedAmount']),
    };
  }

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
