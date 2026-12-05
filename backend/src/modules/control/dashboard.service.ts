import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuthUser } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { toRupees } from '../../common/money';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { nextDocNo } from '../numbering/numbering';
import { Distributor, RouteEntity, Shop } from '../org/org.entities';
import { User } from '../users/user.entity';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { TerritoryTransfer } from './control.entities';
import { TargetsService } from './targets.service';
import { DailyReportsService } from './daily-reports.service';
import { PRIMARY_BY_DISTRIBUTOR, SECONDARY_EVENTS, pkToday } from './sales-sql';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

@Injectable()
export class DashboardService {
  constructor(
    private readonly ds: DataSource,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly targets: TargetsService,
    private readonly reports: DailyReportsService,
  ) {}

  private async distIds(user: AuthUser) {
    const qb = this.ds.createQueryBuilder().from('distributors', 'd').select('d.id', 'id');
    this.scope.applyToDistributors(qb, user);
    return (await qb.getRawMany<{ id: string }>()).map((r) => r.id);
  }

  /**
   * Owner dashboard (SRS 10.4): today and month-to-date sales, money, outstanding, stock,
   * target achievement by zone, top and bottom distributors, and alerts.
   */
  async owner(user: AuthUser) {
    const today = pkToday();
    const month = today.slice(0, 7);
    const mStart = `${month}-01`;
    const ids = await this.distIds(user);
    const prim = async (from: string) => {
      const rows: Array<{ distributor_id: string; kg: string; amount: string }> = ids.length ? await this.ds.query(`SELECT * FROM (${PRIMARY_BY_DISTRIBUTOR}) p WHERE p.distributor_id = ANY($3)`, [from, today, ids]) : [];
      return rows;
    };
    const sec = async (from: string) => {
      const [r] = ids.length ? await this.ds.query(`SELECT COALESCE(SUM(kg),0) AS kg, COALESCE(SUM(amount),0) AS amount FROM (${SECONDARY_EVENTS}) e WHERE e.day BETWEEN $1 AND $2 AND e.distributor_id = ANY($3)`, [from, today, ids]) : [{ kg: 0, amount: 0 }];
      return { kg: r3(Number(r.kg)), amount: toRupees(Number(r.amount)) };
    };
    const received = async (from: string) => {
      const [r] = ids.length ? await this.ds.query(`SELECT COALESCE(SUM(amount),0) AS v FROM payments WHERE payment_date BETWEEN $1 AND $2 AND status NOT IN ('rejected','bounced') AND distributor_id = ANY($3)`, [from, today, ids]) : [{ v: 0 }];
      return toRupees(Number(r.v));
    };
    const sumPrim = (rows: Array<{ kg: string; amount: string }>) => ({ kg: r3(rows.reduce((a, r) => a + Number(r.kg), 0)), amount: toRupees(rows.reduce((a, r) => a + Number(r.amount), 0)) });
    const primToday = await prim(today);
    const primMtd = await prim(mStart);

    const [{ outstanding, over_limit }] = ids.length
      ? await this.ds.query(
          `WITH b AS (SELECT d.id, d.credit_mode, d.credit_limit, COALESCE((SELECT SUM(e.debit - e.credit) FROM ledger_entries e WHERE e.account_type = 'distributor' AND e.account_id = d.id), 0) AS bal
                      FROM distributors d WHERE d.id = ANY($1))
           SELECT COALESCE(SUM(GREATEST(bal, 0)), 0) AS outstanding, COUNT(*) FILTER (WHERE credit_mode <> 'off' AND bal > credit_limit) AS over_limit FROM b`,
          [ids],
        )
      : [{ outstanding: 0, over_limit: 0 }];
    const stockRows: Array<{ kind: string; central: boolean | null; kg: string }> = await this.ds.query(
      `SELECT l.kind, dp.is_central AS central, SUM(m.qty * p.inner_weight_g) / 1000.0 AS kg
         FROM stock_movements m JOIN stock_locations l ON l.id = m.location_id JOIN products p ON p.id = m.product_id LEFT JOIN depots dp ON dp.id = l.owner_id AND l.kind = 'depot'
        WHERE l.kind IN ('depot','transit','distributor','vehicle') GROUP BY 1, 2`,
    );
    const kgOf = (f: (r: { kind: string; central: boolean | null }) => boolean) => r3(stockRows.filter(f).reduce((a, r) => a + Number(r.kg), 0));

    // Top and bottom 10 distributors by % of target (or by KG when no targets are set).
    const ach = await this.targets.achievement(month, 'distributor', user);
    const withT = ach.rows.filter((r) => r.targetKg > 0);
    const ranked = (withT.length ? [...withT].sort((a, b) => (b.pctKg ?? 0) - (a.pctKg ?? 0)) : [...ach.rows].sort((a, b) => b.achievedKg - a.achievedKg)).map((r) => ({
      id: r.refId, code: r.code, name: r.name, nameUr: r.nameUr, achievedKg: r.achievedKg, targetKg: r.targetKg, pctKg: r.pctKg, achievedAmount: r.achievedAmount,
    }));
    const zones = await this.targets.achievement(month, 'zone', user);

    return {
      date: today, month,
      today: { primary: sumPrim(primToday), secondary: await sec(today), received: await received(today) },
      mtd: { primary: sumPrim(primMtd), secondary: await sec(mStart), received: await received(mStart) },
      outstanding: toRupees(Number(outstanding)),
      overLimit: Number(over_limit),
      stockKg: {
        central: kgOf((r) => r.kind === 'depot' && r.central === true),
        depots: kgOf((r) => r.kind === 'depot' && !r.central),
        transit: kgOf((r) => r.kind === 'transit'),
        distributors: kgOf((r) => r.kind === 'distributor'),
        vehicles: kgOf((r) => r.kind === 'vehicle'),
      },
      zones: { daysLeft: zones.daysLeft, rows: zones.rows, totals: zones.totals },
      top: ranked.slice(0, 10),
      bottom: ranked.length > 10 ? ranked.slice(-10).reverse() : [],
      alerts: await this.alerts(user, ids),
    };
  }

  /** Things that need someone's attention now. */
  async alerts(user: AuthUser, ids?: string[]) {
    ids ??= await this.distIds(user);
    const none = !ids.length;
    const q = async <T>(sql: string, params: unknown[]) => (none ? ([] as T[]) : ((await this.ds.query(sql, params)) as T[]));
    const bounced = await q<{ id: string; ref: string; amount: string; code: string; name: string }>(
      `SELECT p.id, COALESCE(p.reference, p.payment_no) AS ref, p.amount, d.code, d.business_name AS name FROM payments p JOIN distributors d ON d.id = p.distributor_id
        WHERE p.status = 'bounced' AND p.updated_at > now() - interval '30 days' AND p.distributor_id = ANY($1) ORDER BY p.updated_at DESC LIMIT 20`,
      [ids],
    );
    const overLimit = await q<{ id: string; code: string; name: string; bal: string; lim: string }>(
      `SELECT * FROM (SELECT d.id, d.code, d.business_name AS name, d.credit_limit AS lim,
              COALESCE((SELECT SUM(e.debit - e.credit) FROM ledger_entries e WHERE e.account_type = 'distributor' AND e.account_id = d.id), 0) AS bal
         FROM distributors d WHERE d.credit_mode <> 'off' AND d.id = ANY($1)) x WHERE bal > lim ORDER BY bal - lim DESC LIMIT 20`,
      [ids],
    );
    const shortages = await q<{ id: string; date: string; salesman: string; cash_diff: string; stock_value: string }>(
      `SELECT sd.id, sd.day_date AS date, u.full_name AS salesman, COALESCE(sd.cash_diff, 0) AS cash_diff,
              COALESCE((SELECT SUM((x->>'value')::bigint) FROM jsonb_array_elements(COALESCE(sd.stock_diff, '[]'::jsonb)) x), 0) AS stock_value
         FROM salesman_days sd JOIN users u ON u.id = sd.salesman_user_id
        WHERE sd.status = 'closed' AND sd.day_date > CURRENT_DATE - 7 AND sd.distributor_id = ANY($1)
          AND (ABS(COALESCE(sd.cash_diff, 0)) >= 500000 OR COALESCE((SELECT SUM((x->>'value')::bigint) FROM jsonb_array_elements(COALESCE(sd.stock_diff, '[]'::jsonb)) x), 0) >= 500000)
        ORDER BY sd.day_date DESC LIMIT 20`,
      [ids],
    );
    const unsynced = await q<{ id: string; name: string; last: Date | null }>(
      `SELECT u.id, u.full_name AS name, (SELECT MAX(received_at) FROM sync_events s WHERE s.user_id = u.id) AS last
         FROM users u JOIN roles r ON r.id = u.role_id
        WHERE r.code = 'salesman' AND u.status = 'active' AND u.distributor_id = ANY($1)
          AND EXISTS (SELECT 1 FROM salesman_days d WHERE d.salesman_user_id = u.id AND d.status <> 'closed')
          AND COALESCE((SELECT MAX(received_at) FROM sync_events s WHERE s.user_id = u.id), 'epoch') < now() - interval '24 hours'
        ORDER BY 3 NULLS FIRST LIMIT 30`,
      [ids],
    );
    const flag = await this.settings.get<number>('helpdesk.flag_after_hours');
    const [{ n: overdueTickets }] = await this.ds.query(`SELECT COUNT(*)::int AS n FROM tickets WHERE status IN ('open','in_progress') AND created_at < now() - ($1 || ' hours')::interval`, [String(flag)]);
    let missingReports = 0;
    if (['all', 'zone'].includes(user.scope)) {
      const b = await this.reports.board(pkToday(), user);
      missingReports = b.rows.filter((r) => r.status === 'missing').length;
    }
    return {
      bouncedCheques: bounced.map((b) => ({ id: b.id, ref: b.ref, amount: toRupees(Number(b.amount)), code: b.code, name: b.name })),
      overLimit: overLimit.map((d) => ({ id: d.id, code: d.code, name: d.name, balance: toRupees(Number(d.bal)), limit: toRupees(Number(d.lim)) })),
      largeShortages: shortages.map((s) => ({ dayId: s.id, date: s.date, salesman: s.salesman, cashDiff: toRupees(Number(s.cash_diff)), stockValue: toRupees(Number(s.stock_value)) })),
      unsyncedPhones: unsynced.map((u) => ({ id: u.id, name: u.name, lastSync: u.last })),
      overdueTickets,
      missingReports,
    };
  }

  /** For IT (SRS 11.4): who used the system today, phones not syncing, sync errors, failed logins, server. */
  async monitoring() {
    const online = await this.ds.query(
      `SELECT u.id, u.username, u.full_name AS name, r.code AS role, MAX(d.last_seen_at) AS last_seen, MAX(d.platform) AS platform, MAX(d.app_version) AS app_version
         FROM devices d JOIN users u ON u.id = d.user_id JOIN roles r ON r.id = u.role_id
        WHERE d.last_seen_at > date_trunc('day', now() + interval '5 hours') - interval '5 hours'
        GROUP BY u.id, u.username, u.full_name, r.code ORDER BY 5 DESC LIMIT 500`,
    );
    const phones = await this.ds.query(
      `SELECT u.id, u.username, u.full_name AS name, dist.code AS distributor, (SELECT MAX(received_at) FROM sync_events s WHERE s.user_id = u.id) AS last_sync
         FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN distributors dist ON dist.id = u.distributor_id
        WHERE r.code = 'salesman' AND u.status = 'active'
          AND COALESCE((SELECT MAX(received_at) FROM sync_events s WHERE s.user_id = u.id), 'epoch') < now() - interval '24 hours'
        ORDER BY 5 NULLS FIRST LIMIT 500`,
    );
    const syncErrors = await this.ds.query(
      `SELECT s.id, s.type, s.error, s.received_at, u.username, u.full_name AS name FROM sync_events s JOIN users u ON u.id = s.user_id
        WHERE s.status = 'error' AND s.received_at > now() - interval '7 days' ORDER BY s.received_at DESC LIMIT 200`,
    );
    const failedLogins = await this.ds.query(
      `SELECT u.id, u.username, u.full_name AS name, u.failed_logins, u.locked_until FROM users u WHERE u.failed_logins > 0 OR u.locked_until > now() ORDER BY u.failed_logins DESC LIMIT 200`,
    );
    const [{ size }] = await this.ds.query(`SELECT pg_size_pretty(pg_database_size(current_database())) AS size`);
    const mem = process.memoryUsage();
    return {
      online: online.map((o: any) => ({ id: o.id, username: o.username, name: o.name, role: o.role, lastSeen: o.last_seen, platform: o.platform, appVersion: o.app_version })),
      notSynced: phones.map((p: any) => ({ id: p.id, username: p.username, name: p.name, distributor: p.distributor, lastSync: p.last_sync })),
      syncErrors: syncErrors.map((e: any) => ({ id: e.id, type: e.type, error: e.error, at: e.received_at, username: e.username, name: e.name })),
      failedLogins: failedLogins.map((f: any) => ({ id: f.id, username: f.username, name: f.name, failedLogins: f.failed_logins, lockedUntil: f.locked_until })),
      server: { uptimeHours: Math.round(process.uptime() / 36) / 100, memoryMb: Math.round(mem.rss / 1048576), databaseSize: size, node: process.version, time: new Date().toISOString() },
    };
  }

  // ------------------------------------------------------------------ territory transfer
  /**
   * Moves routes, their shops (with balances) and optionally salesmen to another distributor (SRS 11.7).
   * History is never edited: each shop's ledger gets a closing and an opening line, and the old account can be closed.
   */
  async transfer(dto: { fromDistributorId: string; toDistributorId: string; routeIds?: string[]; moveSalesmen?: boolean; closeOld?: boolean; note?: string }, user: AuthUser) {
    if (dto.fromDistributorId === dto.toDistributorId) throw new AppError('SAME_DISTRIBUTOR', 422);
    const id = await this.ds.transaction(async (m) => {
      const from = await m.getRepository(Distributor).findOneBy({ id: dto.fromDistributorId });
      const to = await m.getRepository(Distributor).findOneBy({ id: dto.toDistributorId });
      if (!from || !to) throw AppError.notFound('distributor');
      if (to.status !== 'active') throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'distributor', status: to.status });
      const allRoutes = await m.getRepository(RouteEntity).find({ where: { distributorId: from.id } });
      const routes = dto.routeIds?.length ? allRoutes.filter((r) => dto.routeIds!.includes(r.id)) : allRoutes;
      if (dto.routeIds?.length && routes.length !== dto.routeIds.length) throw AppError.notFound('route');
      const all = !dto.routeIds?.length || routes.length === allRoutes.length;
      const shopQb = m.getRepository(Shop).createQueryBuilder('s').where('s.distributor_id = :d', { d: from.id });
      if (!all) shopQb.andWhere('s.route_id IN (:...r)', { r: routes.map((r) => r.id) });
      const shops = routes.length || all ? await shopQb.getMany() : [];
      const salesmenIds = [...new Set(routes.map((r) => r.salesmanUserId).filter((x): x is string => !!x))];
      const salesmen = dto.moveSalesmen && salesmenIds.length ? await m.getRepository(User).find({ where: { id: In(salesmenIds), distributorId: from.id } }) : [];
      for (const s of salesmen) {
        // A salesman moves only with an empty vehicle and settled days.
        const [{ open }] = await m.query(`SELECT COUNT(*)::int AS open FROM salesman_days WHERE salesman_user_id = $1 AND status <> 'closed'`, [s.id]);
        const [{ qty }] = await m.query(
          `SELECT COALESCE(SUM(m.qty), 0)::int AS qty FROM stock_movements m JOIN stock_locations l ON l.id = m.location_id WHERE l.kind IN ('vehicle','vehicle_returns') AND l.owner_id = $1`,
          [s.id],
        );
        if (open > 0 || qty !== 0) throw new AppError('SALESMAN_NOT_SETTLED', 409, { name: s.fullName });
      }
      const no = await nextDocNo(m, 'TT');
      const balances: Array<{ account_id: string; bal: string }> = shops.length
        ? await m.query(`SELECT account_id, SUM(debit - credit) AS bal FROM ledger_entries WHERE account_type = 'shop' AND account_id = ANY($1) GROUP BY 1`, [shops.map((s) => s.id)])
        : [];
      const bal = new Map(balances.map((b) => [b.account_id, Number(b.bal)]));
      const t = await m.getRepository(TerritoryTransfer).save(
        m.getRepository(TerritoryTransfer).create({
          transferNo: no, fromDistributorId: from.id, toDistributorId: to.id, note: dto.note ?? null, createdBy: user.id,
          shopBalanceTotal: shops.reduce((a, s) => a + (bal.get(s.id) ?? 0), 0),
          details: {
            routes: routes.map((r) => ({ id: r.id, code: r.code, name: r.nameEn })),
            shops: shops.map((s) => ({ id: s.id, code: s.code, name: s.shopName, balance: toRupees(bal.get(s.id) ?? 0) })),
            salesmen: salesmen.map((s) => ({ id: s.id, name: s.fullName })),
            closedOld: !!dto.closeOld,
          },
        }),
      );
      const date = pkToday();
      for (const s of shops) {
        const b = bal.get(s.id) ?? 0;
        if (b === 0) continue;
        const line = (debit: number, credit: number, narration: string) =>
          m.getRepository(LedgerEntry).insert({ accountType: 'shop', accountId: s.id, entryDate: date, docType: 'territory_transfer', docId: t.id, docNo: no, debit, credit, narration, createdBy: user.id });
        await line(b < 0 ? -b : 0, b > 0 ? b : 0, `Transferred out of ${from.code}`);
        await line(b > 0 ? b : 0, b < 0 ? -b : 0, `Transferred in to ${to.code}`);
      }
      if (routes.length) await m.getRepository(RouteEntity).update({ id: In(routes.map((r) => r.id)) }, { distributorId: to.id, ...(dto.moveSalesmen ? {} : { salesmanUserId: null }) });
      if (shops.length) await m.getRepository(Shop).update({ id: In(shops.map((s) => s.id)) }, { distributorId: to.id });
      if (salesmen.length) await m.getRepository(User).update({ id: In(salesmen.map((s) => s.id)) }, { distributorId: to.id });
      if (dto.closeOld) await m.getRepository(Distributor).update(from.id, { status: 'closed' });
      await this.audit.log({ actor: user, action: 'transfer', entity: 'territory', entityId: t.id, after: { no, from: from.code, to: to.code, routes: routes.length, shops: shops.length, salesmen: salesmen.length, closeOld: !!dto.closeOld } }, m);
      return t.id;
    });
    return this.getTransfer(id);
  }

  async getTransfer(id: string) {
    const t = await this.ds.getRepository(TerritoryTransfer).findOne({ where: { id }, relations: { fromDistributor: true, toDistributor: true } });
    if (!t) throw AppError.notFound('transfer');
    const d = (x?: Distributor) => (x ? { id: x.id, code: x.code, businessName: x.businessName, businessNameUr: x.businessNameUr } : null);
    return { ...t, fromDistributor: d(t.fromDistributor), toDistributor: d(t.toDistributor) };
  }

  async listTransfers() {
    const rows = await this.ds.getRepository(TerritoryTransfer).find({ relations: { fromDistributor: true, toDistributor: true }, order: { createdAt: 'DESC' }, take: 200 });
    return rows.map((t) => ({ id: t.id, transferNo: t.transferNo, createdAt: t.createdAt, from: t.fromDistributor?.code, to: t.toDistributor?.code, routes: t.details.routes.length, shops: t.details.shops.length, salesmen: t.details.salesmen.length, shopBalanceTotal: t.shopBalanceTotal }));
  }
}
