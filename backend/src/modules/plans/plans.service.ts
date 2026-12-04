import { HttpStatus, Injectable } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { DataSource } from 'typeorm';
import { DepositPlanLine } from './plan.entities';
import { Distributor } from '../org/org.entities';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { OrdersService } from '../orders/orders.service';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { toPaisa, toRupees } from '../../common/money';
import { today } from '../../common/qty';

export class DemandLineDto {
  @IsUUID() productId: string;
  @IsInt() @Min(1) qtyOuter: number;
}
export class PlanLineDto {
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) plannedAmount: number;
  @IsOptional() @IsIn(['bank', 'cash', 'online', 'jazzcash', 'easypaisa', 'cheque']) method?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => DemandLineDto) demand?: DemandLineDto[];
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
export class MissedDto {
  @IsString() @MaxLength(250) reason: string;
}
export class PlanQuery {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsUUID() soUserId?: string;
}
export class PlanReportQuery {
  @IsDateString() from: string;
  @IsDateString() to: string;
}

export type PlanStatus = 'not_planned' | 'planned' | 'deposited' | 'verified' | 'short' | 'missed';

@Injectable()
export class PlansService {
  constructor(
    private readonly ds: DataSource,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
    private readonly orders: OrdersService,
  ) {}

  /**
   * Status from the day's payments: verified/cleared amounts count as verified; submitted/received/
   * deposited count as deposited. Missed = date passed with nothing deposited.
   */
  static status(planned: number, deposited: number, verified: number, date: string, hasLine: boolean): PlanStatus {
    if (!hasLine) return deposited > 0 ? 'deposited' : 'not_planned';
    const past = date < today();
    if (verified >= planned && planned > 0) return 'verified';
    if (deposited + verified === 0) return past ? 'missed' : 'planned';
    if (deposited + verified < planned) return past ? 'short' : 'deposited';
    return 'deposited';
  }

  /** Every distributor in the user's area for the day, with its plan line (if any) and actual deposits. */
  async day(q: PlanQuery, user: AuthUser) {
    const date = q.date ?? today();
    const qb = this.ds
      .createQueryBuilder()
      .from('distributors', 'd')
      .leftJoin('deposit_plan_lines', 'l', 'l.distributor_id = d.id AND l.plan_date = :date', { date })
      .leftJoin('users', 'so', 'so.id = d.so_user_id')
      .leftJoin('primary_orders', 'o', 'o.id = l.order_id')
      .select([
        'd.id AS distributor_id', 'd.code AS code', 'd.business_name AS name', 'd.business_name_ur AS name_ur', 'd.depot_id AS depot_id',
        'd.so_user_id AS so_user_id', 'so.full_name AS so_name',
        'l.id AS line_id', 'l.planned_amount AS planned', 'l.method AS method', 'l.demand AS demand', 'l.note AS note',
        'l.missed_reason AS missed_reason', 'l.order_id AS order_id', 'o.order_no AS order_no', 'o.status AS order_status',
      ])
      .addSelect(
        `(SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.distributor_id = d.id AND p.payment_date = :date AND p.status IN ('submitted','received','deposited'))`,
        'deposited',
      )
      .addSelect(
        `(SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.distributor_id = d.id AND p.payment_date = :date AND p.status IN ('verified','cleared'))`,
        'verified',
      )
      .addSelect(`(SELECT COALESCE(SUM(e.debit - e.credit),0) FROM ledger_entries e WHERE e.account_type = 'distributor' AND e.account_id = d.id)`, 'balance')
      .where(`d.status = 'active'`)
      .orderBy('d.code', 'ASC');
    const c = this.scope.distributorCondition(user, 'd');
    if (c) qb.andWhere(c.sql, c.params);
    if (q.soUserId) qb.andWhere('d.so_user_id = :so', { so: q.soUserId });
    const raw = await qb.getRawMany();
    const lines = raw.map((r) => {
      const planned = Number(r.planned ?? 0);
      const deposited = Number(r.deposited);
      const verified = Number(r.verified);
      return {
        distributorId: r.distributor_id,
        code: r.code,
        name: r.name,
        nameUr: r.name_ur,
        depotId: r.depot_id,
        soUserId: r.so_user_id,
        soName: r.so_name,
        lineId: r.line_id,
        plannedAmount: toRupees(planned),
        method: r.method,
        demand: r.demand ?? [],
        note: r.note,
        missedReason: r.missed_reason,
        orderId: r.order_id,
        orderNo: r.order_no,
        orderStatus: r.order_status,
        deposited: toRupees(deposited),
        verified: toRupees(verified),
        balance: toRupees(Number(r.balance)),
        status: PlansService.status(planned, deposited, verified, date, !!r.line_id),
      };
    });
    const sum = (k: 'plannedAmount' | 'deposited' | 'verified') => lines.reduce((a, l) => a + l[k], 0);
    const demandOuter = lines.reduce((a, l) => a + (l.demand as any[]).reduce((b, d) => b + d.qtyOuter, 0), 0);
    return {
      date,
      totals: {
        distributors: lines.length,
        planned: lines.filter((l) => l.lineId).length,
        plannedAmount: sum('plannedAmount'),
        deposited: sum('deposited'),
        verified: sum('verified'),
        demandOuter,
      },
      lines,
    };
  }

  private async check(user: AuthUser, distributorId: string, date: string) {
    await this.scope.assertDistributor(user, distributorId);
    // Plans are for today or the future; history stays as it was.
    if (date < today()) throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'plan', status: date });
  }

  async upsert(date: string, distributorId: string, dto: PlanLineDto, user: AuthUser) {
    await this.check(user, distributorId, date);
    await this.ds.transaction(async (m) => {
      const d = await m.getRepository(Distributor).findOneByOrFail({ id: distributorId });
      const repo = m.getRepository(DepositPlanLine);
      const cur = await repo.findOne({ where: { planDate: date, distributorId } });
      const data = {
        plannedAmount: toPaisa(dto.plannedAmount),
        method: dto.method ?? null,
        demand: dto.demand ?? cur?.demand ?? [],
        note: dto.note ?? null,
      };
      const saved = cur
        ? await repo.save({ ...cur, ...data })
        : await repo.save(repo.create({ ...data, planDate: date, distributorId, soUserId: d.soUserId, enteredBy: user.id }));
      await this.audit.log({ actor: user, action: cur ? 'update' : 'create', entity: 'deposit_plan', entityId: saved.id, before: cur, after: saved }, m);
    });
    return this.lineOf(date, distributorId, user);
  }

  async missed(date: string, distributorId: string, reason: string, user: AuthUser) {
    await this.scope.assertDistributor(user, distributorId);
    if (!reason?.trim()) throw new AppError('REASON_REQUIRED', 422);
    const repo = this.ds.getRepository(DepositPlanLine);
    const cur = await repo.findOne({ where: { planDate: date, distributorId } });
    if (!cur) throw AppError.notFound('plan');
    await repo.update(cur.id, { missedReason: reason });
    await this.audit.log({ actor: user, action: 'missed_reason', entity: 'deposit_plan', entityId: cur.id, after: { reason } });
    return this.lineOf(date, distributorId, user);
  }

  /** Turns the plan's demand into an order (draft, or submitted at once). */
  async createOrder(date: string, distributorId: string, submit: boolean, user: AuthUser) {
    await this.scope.assertDistributor(user, distributorId);
    const repo = this.ds.getRepository(DepositPlanLine);
    const cur = await repo.findOne({ where: { planDate: date, distributorId } });
    if (!cur || !cur.demand.length) throw new AppError('EMPTY_LINES', 422);
    if (cur.orderId) throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'plan', status: 'ordered' });
    const order = await this.orders.create({ distributorId, lines: cur.demand, submit, note: `Deposit plan ${date}` }, user);
    await repo.update(cur.id, { orderId: (order as unknown as { id: string }).id });
    return this.lineOf(date, distributorId, user);
  }

  private async lineOf(date: string, distributorId: string, user: AuthUser) {
    const day = await this.day({ date }, user);
    return day.lines.find((l) => l.distributorId === distributorId);
  }

  /** Planned vs actual per SO and distributor over a period. */
  async report(q: PlanReportQuery, user: AuthUser) {
    const qb = this.ds
      .createQueryBuilder()
      .from('deposit_plan_lines', 'l')
      .innerJoin('distributors', 'd', 'd.id = l.distributor_id')
      .leftJoin('users', 'so', 'so.id = l.so_user_id')
      .select(['d.code AS code', 'd.business_name AS name', `coalesce(so.full_name, '-') AS so`])
      .addSelect('COUNT(*)', 'days')
      .addSelect('SUM(l.planned_amount)', 'planned')
      .addSelect(
        `SUM((SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.distributor_id = l.distributor_id AND p.payment_date = l.plan_date AND p.status IN ('verified','cleared')))`,
        'actual',
      )
      .addSelect(
        `SUM(CASE WHEN (SELECT COUNT(*) FROM payments p WHERE p.distributor_id = l.distributor_id AND p.payment_date = l.plan_date AND p.status NOT IN ('rejected','bounced')) = 0 AND l.plan_date < CURRENT_DATE THEN 1 ELSE 0 END)`,
        'missed',
      )
      .where('l.plan_date BETWEEN :from AND :to', { from: q.from, to: q.to })
      .groupBy('d.code')
      .addGroupBy('d.business_name')
      .addGroupBy('so.full_name')
      .orderBy('so', 'ASC')
      .addOrderBy('d.code', 'ASC');
    const c = this.scope.distributorCondition(user, 'd');
    if (c) qb.andWhere(c.sql, c.params);
    const rows = (await qb.getRawMany()).map((r) => {
      const planned = toRupees(Number(r.planned));
      const actual = toRupees(Number(r.actual));
      return { so: r.so, code: r.code, name: r.name, days: Number(r.days), planned, actual, difference: actual - planned, missed: Number(r.missed), achievedPct: planned ? Math.round((actual / planned) * 100) : 0 };
    });
    return {
      title: { en: `Deposit plan vs actual ${q.from} to ${q.to}`, ur: `ڈپازٹ پلان بمقابلہ اصل ${q.from} تا ${q.to}` },
      columns: [
        { key: 'so', en: 'Sales Officer', ur: 'سیلز آفیسر' },
        { key: 'code', en: 'Code', ur: 'کوڈ' },
        { key: 'name', en: 'Distributor', ur: 'ڈسٹری بیوٹر' },
        { key: 'days', en: 'Days planned', ur: 'پلان کے دن', type: 'number' },
        { key: 'planned', en: 'Planned', ur: 'پلان', type: 'money' },
        { key: 'actual', en: 'Verified deposits', ur: 'تصدیق شدہ ڈپازٹ', type: 'money' },
        { key: 'difference', en: 'Difference', ur: 'فرق', type: 'money' },
        { key: 'achievedPct', en: 'Achieved %', ur: 'حاصل %', type: 'number' },
        { key: 'missed', en: 'Missed days', ur: 'نہ ہونے والے دن', type: 'number' },
      ],
      rows,
      totals: {
        days: rows.reduce((a, r) => a + r.days, 0),
        planned: rows.reduce((a, r) => a + r.planned, 0),
        actual: rows.reduce((a, r) => a + r.actual, 0),
        difference: rows.reduce((a, r) => a + r.difference, 0),
        missed: rows.reduce((a, r) => a + r.missed, 0),
      },
    };
  }
}
