import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuthUser } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { toRupees } from '../../common/money';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { User } from '../users/user.entity';
import { DailyReport, Notification } from './control.entities';
import { PK_DATE, SECONDARY_EVENTS, pkToday } from './sales-sql';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** ISO weekday 1 = Monday … 7 = Sunday, as stored on routes. */
const weekday = (date: string) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

@Injectable()
export class DailyReportsService {
  constructor(
    private readonly ds: DataSource,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  /** The SO whose report is asked for: the SO themself, or one the viewer can see. */
  private async soFor(user: AuthUser, soUserId?: string) {
    const id = user.roleCode === 'so' ? user.id : soUserId;
    if (!id) throw new AppError('VALIDATION_FAILED', 422);
    const so = await this.ds.getRepository(User).findOne({ where: { id }, relations: { role: true } });
    if (!so || so.role.code !== 'so') throw AppError.notFound('user');
    if (user.scope === 'zone' && so.zoneId !== user.zoneId) throw AppError.outOfScope();
    if (!['all', 'zone', 'so'].includes(user.scope)) throw AppError.outOfScope();
    return so;
  }

  /**
   * The figures of one SO's day, built from the salesmen's synced records (SRS 10.2):
   * per salesman, per distributor, and totals.
   */
  async build(date: string, soUserId: string) {
    const dists: Array<{ id: string; code: string; name: string; name_ur: string | null }> = await this.ds.query(
      `SELECT id, code, business_name AS name, business_name_ur AS name_ur FROM distributors WHERE so_user_id = $1 AND status <> 'closed' ORDER BY code`,
      [soUserId],
    );
    const distIds = dists.map((d) => d.id);
    const salesmen = distIds.length
      ? await this.ds.getRepository(User).createQueryBuilder('u').innerJoin('u.role', 'r').where(`r.code = 'salesman' AND u.distributor_id IN (:...ids)`, { ids: distIds }).orderBy('u.fullName').getMany()
      : [];
    const smIds = salesmen.map((s) => s.id);
    const q = async <T>(sql: string, params: unknown[]): Promise<T[]> => (smIds.length ? this.ds.query(sql, params) : []);

    const sales = await q<{ sid: string; kg: string; amount: string; van: string; delivered: string }>(
      `SELECT salesman_user_id AS sid, SUM(kg) AS kg, SUM(amount) AS amount,
              SUM(CASE WHEN kind = 'van_sale' THEN amount ELSE 0 END) AS van, SUM(CASE WHEN kind = 'delivery' THEN amount ELSE 0 END) AS delivered
         FROM (${SECONDARY_EVENTS}) e WHERE e.day = $1 AND e.salesman_user_id = ANY($2) GROUP BY salesman_user_id`,
      [date, smIds],
    );
    const bookings = await q<{ sid: string; n: string; amount: string }>(
      `SELECT salesman_user_id AS sid, COUNT(*) AS n, SUM(net) AS amount FROM shop_bills WHERE kind = 'booking' AND ${PK_DATE('bill_at')} = $1 AND salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    // Cash sale = money taken against a bill of the same day; recovery = everything else (old balances).
    const money = await q<{ sid: string; cash_sale: string; recovery: string; cash: string; total: string }>(
      `SELECT r.salesman_user_id AS sid,
              SUM(CASE WHEN b.id IS NOT NULL AND ${PK_DATE('b.bill_at')} = $1 THEN r.amount ELSE 0 END) AS cash_sale,
              SUM(CASE WHEN b.id IS NOT NULL AND ${PK_DATE('b.bill_at')} = $1 THEN 0 ELSE r.amount END) AS recovery,
              SUM(CASE WHEN r.method = 'cash' THEN r.amount ELSE 0 END) AS cash, SUM(r.amount) AS total
         FROM shop_receipts r LEFT JOIN shop_bills b ON b.id = r.bill_id
        WHERE ${PK_DATE('r.received_at')} = $1 AND r.salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    const visits = await q<{ sid: string; visited: string; productive: string; off_route: string }>(
      `SELECT salesman_user_id AS sid, COUNT(DISTINCT shop_id) AS visited,
              COUNT(DISTINCT shop_id) FILTER (WHERE outcome IN ('sale','booking','delivery')) AS productive,
              COUNT(DISTINCT shop_id) FILTER (WHERE off_route) AS off_route
         FROM visits WHERE ${PK_DATE('visited_at')} = $1 AND salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    // Missed = active shops on the salesman's routes for this weekday that were not visited.
    const missed = await q<{ sid: string; missed: string; routes: string }>(
      `SELECT r.salesman_user_id AS sid, string_agg(DISTINCT coalesce(r.name_en, r.code), ', ') AS routes,
              COUNT(s.id) FILTER (WHERE s.id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM visits v WHERE v.shop_id = s.id AND v.salesman_user_id = r.salesman_user_id AND ${PK_DATE('v.visited_at')} = $1)) AS missed
         FROM routes r LEFT JOIN shops s ON s.route_id = r.id AND s.status = 'active'
        WHERE r.active AND $3 = ANY(r.weekdays) AND r.salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds, weekday(date)],
    );
    const newShops = await q<{ sid: string; n: string }>(
      `SELECT user_id AS sid, COUNT(*) AS n FROM sync_events WHERE type = 'shop' AND status = 'ok' AND ${PK_DATE('received_at')} = $1 AND user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    const returns = await q<{ sid: string; amount: string }>(
      `SELECT salesman_user_id AS sid, SUM(amount) AS amount FROM shop_returns WHERE ${PK_DATE('returned_at')} = $1 AND salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    const discounts = await q<{ sid: string; zm_so: string; dist: string }>(
      `SELECT salesman_user_id AS sid, SUM(zm_so_discount) AS zm_so, SUM(dist_discount) AS dist FROM shop_bills WHERE ${PK_DATE('bill_at')} = $1 AND salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    const unsettled = await q<{ sid: string; n: string }>(
      `SELECT salesman_user_id AS sid, COUNT(*) AS n FROM salesman_days WHERE status IN ('open','unsettled') AND day_date < $1 AND salesman_user_id = ANY($2) GROUP BY 1`,
      [date, smIds],
    );
    const by = <T extends { sid: string }>(rows: T[]) => new Map(rows.map((r) => [r.sid, r]));
    const [S, B, M, V, X, N, R, D, U] = [by(sales), by(bookings), by(money), by(visits), by(missed), by(newShops), by(returns), by(discounts), by(unsettled)];

    const salesmanRows = salesmen.map((s) => {
      const amount = Number(S.get(s.id)?.amount ?? 0);
      const cashSale = Number(M.get(s.id)?.cash_sale ?? 0);
      return {
        id: s.id, name: s.fullName, nameUr: s.fullNameUr, distributorId: s.distributorId,
        routes: X.get(s.id)?.routes ?? '',
        kg: r3(Number(S.get(s.id)?.kg ?? 0)),
        sold: toRupees(amount),
        vanSales: toRupees(Number(S.get(s.id)?.van ?? 0)),
        delivered: toRupees(Number(S.get(s.id)?.delivered ?? 0)),
        bookings: Number(B.get(s.id)?.n ?? 0),
        bookedAmount: toRupees(Number(B.get(s.id)?.amount ?? 0)),
        cashSale: toRupees(cashSale),
        recovery: toRupees(Number(M.get(s.id)?.recovery ?? 0)),
        collected: toRupees(Number(M.get(s.id)?.total ?? 0)),
        cashInHand: toRupees(Number(M.get(s.id)?.cash ?? 0)),
        creditGiven: toRupees(Math.max(0, amount - cashSale)),
        visited: Number(V.get(s.id)?.visited ?? 0),
        productive: Number(V.get(s.id)?.productive ?? 0),
        offRoute: Number(V.get(s.id)?.off_route ?? 0),
        missed: Number(X.get(s.id)?.missed ?? 0),
        newShops: Number(N.get(s.id)?.n ?? 0),
        returns: toRupees(Number(R.get(s.id)?.amount ?? 0)),
        zmSoDiscount: toRupees(Number(D.get(s.id)?.zm_so ?? 0)),
        distDiscount: toRupees(Number(D.get(s.id)?.dist ?? 0)),
        unsettledDays: Number(U.get(s.id)?.n ?? 0),
      };
    });

    const plans: Array<{ distributor_id: string; planned: string }> = distIds.length
      ? await this.ds.query(`SELECT distributor_id, planned_amount AS planned FROM deposit_plan_lines WHERE plan_date = $1 AND distributor_id = ANY($2)`, [date, distIds])
      : [];
    const deposits: Array<{ distributor_id: string; amount: string }> = distIds.length
      ? await this.ds.query(`SELECT distributor_id, SUM(amount) AS amount FROM payments WHERE payment_date = $1 AND status <> 'rejected' AND distributor_id = ANY($2) GROUP BY 1`, [date, distIds])
      : [];
    const stock: Array<{ owner_id: string; kg: string }> = distIds.length
      ? await this.ds.query(
          `SELECT l.owner_id, SUM(m.qty * p.inner_weight_g) / 1000.0 AS kg FROM stock_movements m JOIN stock_locations l ON l.id = m.location_id JOIN products p ON p.id = m.product_id
            WHERE l.kind = 'distributor' AND l.owner_id = ANY($1) GROUP BY 1`,
          [distIds],
        )
      : [];
    const sumKeys = ['kg', 'sold', 'vanSales', 'delivered', 'bookings', 'bookedAmount', 'cashSale', 'recovery', 'collected', 'cashInHand', 'creditGiven', 'visited', 'productive', 'offRoute', 'missed', 'newShops', 'returns', 'zmSoDiscount', 'distDiscount'] as const;
    const add = (rows: typeof salesmanRows) =>
      Object.fromEntries(sumKeys.map((k) => [k, Math.round(rows.reduce((a, r) => a + Number(r[k]), 0) * 1000) / 1000])) as Record<(typeof sumKeys)[number], number>;
    const distributors = dists.map((d) => {
      const rows = salesmanRows.filter((s) => s.distributorId === d.id);
      return {
        id: d.id, code: d.code, name: d.name, nameUr: d.name_ur,
        totals: add(rows),
        plannedDeposit: toRupees(Number(plans.find((p) => p.distributor_id === d.id)?.planned ?? 0)),
        actualDeposit: toRupees(Number(deposits.find((p) => p.distributor_id === d.id)?.amount ?? 0)),
        closingStockKg: r3(Number(stock.find((s) => s.owner_id === d.id)?.kg ?? 0)),
        salesmen: rows,
      };
    });
    const totals = {
      ...add(salesmanRows),
      plannedDeposit: Math.round(distributors.reduce((a, d) => a + d.plannedDeposit, 0) * 100) / 100,
      actualDeposit: Math.round(distributors.reduce((a, d) => a + d.actualDeposit, 0) * 100) / 100,
      closingStockKg: r3(distributors.reduce((a, d) => a + d.closingStockKg, 0)),
    };
    return { date, soUserId, totals, distributors };
  }

  /** The SO's report for a day: live figures plus what was submitted, if anything. */
  async get(date: string, user: AuthUser, soUserId?: string) {
    const so = await this.soFor(user, soUserId);
    const report = await this.ds.getRepository(DailyReport).findOne({ where: { soUserId: so.id, reportDate: date } });
    return { so: { id: so.id, fullName: so.fullName, fullNameUr: so.fullNameUr }, report, figures: await this.build(date, so.id) };
  }

  /** SO adds remarks and submits (again, until the ZM has commented). */
  async submit(date: string, remarks: string | undefined, user: AuthUser) {
    if (date > pkToday()) throw new AppError('VALIDATION_FAILED', 422);
    const repo = this.ds.getRepository(DailyReport);
    const cur = await repo.findOne({ where: { soUserId: user.id, reportDate: date } });
    if (cur?.zmComment) throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'report', status: 'commented' });
    const figures = await this.build(date, user.id);
    const saved = await repo.save({ ...(cur ?? {}), soUserId: user.id, reportDate: date, remarks: remarks?.trim() || null, snapshot: figures as unknown as Record<string, unknown>, submittedAt: new Date() });
    await this.audit.log({ actor: user, action: 'submit', entity: 'daily_report', entityId: saved.id, after: { date, remarks } });
    return saved;
  }

  async comment(id: string, comment: string, user: AuthUser) {
    const r = await this.ds.getRepository(DailyReport).findOne({ where: { id }, relations: { so: true } });
    if (!r) throw AppError.notFound('report');
    if (user.scope === 'zone' && r.so!.zoneId !== user.zoneId) throw AppError.outOfScope();
    if (!comment?.trim()) throw new AppError('REASON_REQUIRED', 422);
    await this.ds.getRepository(DailyReport).update(id, { zmComment: comment.trim(), commentBy: user.id, commentAt: new Date() });
    await this.ds.getRepository(Notification).insert({ userId: r.soUserId, kind: 'report_comment', params: { date: r.reportDate, comment: comment.trim() } });
    return this.ds.getRepository(DailyReport).findOneByOrFail({ id });
  }

  /**
   * ZM / Owner view: every SO in scope for the day, submitted or not, with live headline figures and zone totals.
   * After the reminder time, a missing report notifies the ZM once.
   */
  async board(date: string, user: AuthUser) {
    const qb = this.ds.getRepository(User).createQueryBuilder('u').innerJoin('u.role', 'r').leftJoinAndSelect('u.zone', 'z').where(`r.code = 'so' AND u.status = 'active'`).orderBy('z.code').addOrderBy('u.fullName');
    if (user.scope === 'zone') qb.andWhere('u.zone_id = :z', { z: user.zoneId });
    else if (user.scope === 'so') qb.andWhere('u.id = :me', { me: user.id });
    else if (user.scope !== 'all') throw AppError.outOfScope();
    const sos = await qb.getMany();
    const reports = sos.length ? await this.ds.getRepository(DailyReport).find({ where: { reportDate: date, soUserId: In(sos.map((s) => s.id)) } }) : [];
    const remindAt = await this.settings.get<string>('reports.so_reminder_time');
    const nowPk = new Date(Date.now() + 5 * 3600_000).toISOString();
    const late = date < pkToday() || (date === pkToday() && nowPk.slice(11, 16) >= remindAt);
    const rows: Array<{ so: unknown; zone: unknown; status: string; reportId: string | null; submittedAt: Date | null; remarks: string | null; zmComment: string | null; totals: Record<string, number> }> = [];
    for (const so of sos) {
      const f = await this.build(date, so.id);
      const rep = reports.find((r) => r.soUserId === so.id) ?? null;
      rows.push({
        so: { id: so.id, fullName: so.fullName, fullNameUr: so.fullNameUr },
        zone: so.zone ? { id: so.zone.id, code: so.zone.code, nameEn: so.zone.nameEn, nameUr: so.zone.nameUr } : null,
        status: rep ? 'submitted' : late ? 'missing' : 'waiting',
        reportId: rep?.id ?? null, submittedAt: rep?.submittedAt ?? null, remarks: rep?.remarks ?? null, zmComment: rep?.zmComment ?? null,
        totals: f.totals,
      });
      if (!rep && late && date === pkToday() && so.supervisorId) {
        await this.ds.query(
          `INSERT INTO notifications (user_id, kind, params, dedupe_key) VALUES ($1, 'report_missing', $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
          [so.supervisorId, JSON.stringify({ so: so.fullName, soUr: so.fullNameUr, date }), `report_missing:${so.id}:${date}`],
        );
      }
    }
    const keys = ['kg', 'sold', 'collected', 'recovery', 'visited', 'productive', 'missed'] as const;
    const totals = Object.fromEntries(keys.map((k) => [k, Math.round(rows.reduce((a, r) => a + Number(r.totals[k]), 0) * 1000) / 1000]));
    return { date, late, rows, totals, submitted: rows.filter((r) => r.status === 'submitted').length };
  }
}
