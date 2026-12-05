import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuthUser, hasPermission } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { toPaisa, toRupees } from '../../common/money';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { Target, TargetLevel } from './control.entities';
import { PRIMARY_BY_DISTRIBUTOR, SECONDARY_EVENTS, daysLeft, monthRange, pkToday } from './sales-sql';
import { User } from '../users/user.entity';

export interface AchievementRow {
  refId: string | null;
  code: string;
  name: string;
  nameUr: string | null;
  targetKg: number;
  targetAmount: number;
  /** true when the target is the sum of the distributors' targets (not set directly). */
  derived: boolean;
  achievedKg: number;
  achievedAmount: number;
  pctKg: number | null;
  pctAmount: number | null;
  requiredKgPerDay: number;
  requiredAmountPerDay: number;
  rank: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const pct = (a: number, t: number) => (t > 0 ? Math.round((a * 1000) / t) / 10 : null);

@Injectable()
export class TargetsService {
  constructor(
    private readonly ds: DataSource,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
  ) {}

  /** Distributors the user can see, with their zone and SO. */
  private async distributors(user: AuthUser) {
    const qb = this.ds.createQueryBuilder().from('distributors', 'd').select(['d.id AS id', 'd.code AS code', 'd.business_name AS name', 'd.business_name_ur AS name_ur', 'd.zone_id AS zone_id', 'd.so_user_id AS so_user_id']).where(`d.status <> 'closed'`);
    this.scope.applyToDistributors(qb, user);
    return qb.orderBy('d.code').getRawMany<{ id: string; code: string; name: string; name_ur: string | null; zone_id: string; so_user_id: string | null }>();
  }

  /**
   * Targets and achievement for one level in a month (SRS 10.1): achieved, %, days left and the amount
   * needed per day for the rest of the month, ranked by % achieved (KG).
   */
  async achievement(month: string, level: TargetLevel, user: AuthUser) {
    const { from, to } = monthRange(month);
    const left = daysLeft(month, pkToday());
    const dists = await this.distributors(user);
    const distIds = dists.map((d) => d.id);
    const targets = await this.ds.getRepository(Target).find({ where: { month } });
    const tOf = (lvl: TargetLevel, ref: string | null) => targets.find((t) => t.level === lvl && t.refId === ref);
    const distTarget = new Map(dists.map((d) => [d.id, tOf('distributor', d.id)]));

    type Group = { refId: string | null; code: string; name: string; nameUr: string | null; dists: string[] };
    let groups: Group[] = [];
    let achieved = new Map<string | null, { kg: number; amount: number }>();

    if (level === 'salesman') {
      const qb = this.ds.getRepository(User).createQueryBuilder('u').innerJoin('u.role', 'r').where(`r.code = 'salesman' AND u.status = 'active'`).orderBy('u.fullName');
      if (user.scope === 'salesman') qb.andWhere('u.id = :me', { me: user.id });
      else this.scope.applyByDistributorId(qb, user, 'u.distributor_id');
      const sm = await qb.getMany();
      groups = sm.map((u) => ({ refId: u.id, code: u.username, name: u.fullName, nameUr: u.fullNameUr, dists: [] }));
      if (sm.length) {
        const rows: Array<{ salesman_user_id: string; kg: string; amount: string }> = await this.ds.query(
          `SELECT salesman_user_id, SUM(kg) AS kg, SUM(amount) AS amount FROM (${SECONDARY_EVENTS}) e
            WHERE e.day BETWEEN $1 AND $2 AND e.salesman_user_id = ANY($3) GROUP BY salesman_user_id`,
          [from, to, sm.map((u) => u.id)],
        );
        achieved = new Map(rows.map((r) => [r.salesman_user_id, { kg: Number(r.kg), amount: Number(r.amount) }]));
      }
    } else {
      const prim: Array<{ distributor_id: string; kg: string; amount: string }> = distIds.length ? await this.ds.query(`SELECT * FROM (${PRIMARY_BY_DISTRIBUTOR}) p WHERE p.distributor_id = ANY($3)`, [from, to, distIds]) : [];
      const pMap = new Map(prim.map((p) => [p.distributor_id, { kg: Number(p.kg), amount: Number(p.amount) }]));
      if (level === 'distributor') groups = dists.map((d) => ({ refId: d.id, code: d.code, name: d.name, nameUr: d.name_ur, dists: [d.id] }));
      if (level === 'company') groups = [{ refId: null, code: 'VT', name: 'Company', nameUr: 'کمپنی', dists: distIds }];
      if (level === 'zone') {
        const zoneIds = [...new Set(dists.map((d) => d.zone_id))];
        const zones: Array<{ id: string; code: string; name_en: string; name_ur: string | null }> = zoneIds.length ? await this.ds.query(`SELECT id, code, name_en, name_ur FROM zones WHERE id = ANY($1) ORDER BY code`, [zoneIds]) : [];
        groups = zones.map((z) => ({ refId: z.id, code: z.code, name: z.name_en, nameUr: z.name_ur, dists: dists.filter((d) => d.zone_id === z.id).map((d) => d.id) }));
      }
      if (level === 'so') {
        const soIds = [...new Set(dists.map((d) => d.so_user_id).filter((x): x is string => !!x))];
        const sos = soIds.length ? await this.ds.getRepository(User).find({ where: { id: In(soIds) }, order: { fullName: 'ASC' } }) : [];
        groups = sos.map((u) => ({ refId: u.id, code: u.username, name: u.fullName, nameUr: u.fullNameUr, dists: dists.filter((d) => d.so_user_id === u.id).map((d) => d.id) }));
      }
      for (const g of groups) {
        const a = g.dists.reduce((acc, id) => ({ kg: acc.kg + (pMap.get(id)?.kg ?? 0), amount: acc.amount + (pMap.get(id)?.amount ?? 0) }), { kg: 0, amount: 0 });
        achieved.set(g.refId, a);
      }
    }

    const rows: AchievementRow[] = groups.map((g) => {
      const own = tOf(level, g.refId);
      let tKg = own?.kg ?? 0;
      let tAmt = own?.amount ?? 0;
      let derived = false;
      if (!own && level !== 'distributor' && level !== 'salesman') {
        // ZM, SO and company targets default to the sum of their distributors' targets.
        for (const id of g.dists) {
          tKg += distTarget.get(id)?.kg ?? 0;
          tAmt += distTarget.get(id)?.amount ?? 0;
        }
        derived = true;
      }
      const a = achieved.get(g.refId) ?? { kg: 0, amount: 0 };
      return {
        refId: g.refId, code: g.code, name: g.name, nameUr: g.nameUr, targetKg: r3(tKg), targetAmount: toRupees(tAmt), derived,
        achievedKg: r3(a.kg), achievedAmount: toRupees(a.amount), pctKg: pct(a.kg, tKg), pctAmount: pct(a.amount, tAmt),
        requiredKgPerDay: left > 0 ? r3(Math.max(0, tKg - a.kg) / left) : 0,
        requiredAmountPerDay: left > 0 ? toRupees(Math.ceil(Math.max(0, tAmt - a.amount) / left)) : 0,
        rank: 0,
      };
    });
    // Rank by % achieved in KG; those without a target rank by KG sold, after the rest.
    const sorted = [...rows].sort((x, y) => (y.pctKg ?? -1) - (x.pctKg ?? -1) || y.achievedKg - x.achievedKg);
    sorted.forEach((r, i) => (r.rank = i + 1));
    const total = rows.reduce(
      (t, r) => ({ targetKg: r3(t.targetKg + r.targetKg), targetAmount: t.targetAmount + r.targetAmount, achievedKg: r3(t.achievedKg + r.achievedKg), achievedAmount: t.achievedAmount + r.achievedAmount }),
      { targetKg: 0, targetAmount: 0, achievedKg: 0, achievedAmount: 0 },
    );
    return {
      month, level, daysInMonth: monthRange(month).days, daysLeft: left, rows,
      totals: { ...total, targetAmount: Math.round(total.targetAmount * 100) / 100, achievedAmount: Math.round(total.achievedAmount * 100) / 100, pctKg: pct(total.achievedKg, total.targetKg), pctAmount: pct(total.achievedAmount, total.targetAmount) },
    };
  }

  /** Sets targets for one level. Distributors set only their own salesmen's targets. */
  async set(month: string, level: TargetLevel, lines: Array<{ refId?: string | null; kg: number; amount: number }>, user: AuthUser) {
    if (level === 'salesman') {
      if (!hasPermission(user, 'targets.salesmen') && !hasPermission(user, 'targets.manage')) throw AppError.forbidden();
      const ids = lines.map((l) => l.refId).filter((x): x is string => !!x);
      const sm = await this.ds.getRepository(User).find({ where: { id: In(ids) }, relations: { role: true } });
      for (const id of ids) {
        const u = sm.find((x) => x.id === id);
        if (!u || u.role.code !== 'salesman' || !u.distributorId) throw AppError.notFound('user');
        await this.scope.assertDistributor(user, u.distributorId);
      }
    } else if (!hasPermission(user, 'targets.manage')) throw AppError.forbidden();
    if (level === 'company' && lines.some((l) => l.refId)) throw new AppError('VALIDATION_FAILED', 422);
    if (level !== 'company' && lines.some((l) => !l.refId)) throw new AppError('VALIDATION_FAILED', 422);
    await this.ds.transaction(async (m) => {
      const repo = m.getRepository(Target);
      for (const l of lines) {
        const refId = level === 'company' ? null : l.refId!;
        const cur = await repo.findOne({ where: { month, level, refId: refId ?? (null as unknown as string) } });
        const kg = Math.max(0, Number(l.kg) || 0);
        const amount = Math.max(0, toPaisa(l.amount || 0));
        // Zero on both clears an override, so ZM/SO targets fall back to the sum again.
        if (kg === 0 && amount === 0) {
          if (cur) await repo.delete(cur.id);
          continue;
        }
        await repo.save({ ...(cur ?? {}), month, level, refId, kg, amount, setBy: user.id });
      }
      await this.audit.log({ actor: user, action: 'setting', entity: 'target', after: { month, level, lines } }, m);
    });
    return this.achievement(month, level, user);
  }
}
