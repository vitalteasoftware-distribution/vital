import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Depot, Distributor, RouteEntity, Shop, Zone } from './org.entities';
import { User } from '../users/user.entity';
import {
  DepotDto, DistributorDto, DistributorQuery, RouteDto, ShopDto, ShopQuery, UpdateDepotDto, UpdateDistributorDto,
  UpdateRouteDto, UpdateShopDto, UpdateZoneDto, ZoneDto,
} from './org.dto';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from './scope.service';
import { toPaisa, toRupees } from '../../common/money';
import { pageOf } from '../../common/pagination';
import { SettingsService } from '../settings/settings.service';

/** Rupee fields in DTOs are converted to paisa before saving; and back when returned. */
const withRupees = <T extends { creditLimit: number }>(e: T) => ({ ...e, creditLimit: toRupees(e.creditLimit) });

@Injectable()
export class OrgService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Zone) private readonly zones: Repository<Zone>,
    @InjectRepository(Depot) private readonly depots: Repository<Depot>,
    @InjectRepository(Distributor) private readonly distributors: Repository<Distributor>,
    @InjectRepository(RouteEntity) private readonly routes: Repository<RouteEntity>,
    @InjectRepository(Shop) private readonly shops: Repository<Shop>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
    private readonly settings: SettingsService,
  ) {}

  // ---------- generic create/update with audit ----------
  private async createAudited<E extends { id: string }>(entity: string, repo: Repository<E>, data: Partial<E>, actor: AuthUser) {
    return this.ds.transaction(async (m) => {
      const saved = (await m.getRepository(repo.target).save(m.getRepository(repo.target).create(data as any))) as unknown as E;
      await this.audit.log({ actor, action: 'create', entity, entityId: saved.id, after: saved }, m);
      return saved;
    });
  }

  private async updateAudited<E extends { id: string }>(entity: string, repo: Repository<E>, id: string, data: Partial<E>, actor: AuthUser) {
    return this.ds.transaction(async (m) => {
      const r = m.getRepository(repo.target);
      const before = (await r.findOne({ where: { id } as any })) as E | null;
      if (!before) throw AppError.notFound(entity);
      const saved = (await r.save({ ...before, ...data } as any)) as E;
      await this.audit.log({ actor, action: 'update', entity, entityId: id, before, after: saved }, m);
      return saved;
    });
  }

  // ---------- zones ----------
  listZones() {
    return this.zones.find({ order: { code: 'ASC' } });
  }
  async createZone(dto: ZoneDto, actor: AuthUser) {
    if (await this.zones.exists({ where: { code: dto.code } })) throw AppError.exists('zone', 'code');
    return this.createAudited('zone', this.zones, dto, actor);
  }
  updateZone(id: string, dto: UpdateZoneDto, actor: AuthUser) {
    return this.updateAudited('zone', this.zones, id, dto, actor);
  }

  // ---------- depots ----------
  listDepots(user: AuthUser) {
    if (user.scope === 'depot') return this.depots.find({ where: { id: user.depotId ?? undefined } });
    return this.depots.find({ order: { isCentral: 'DESC', code: 'ASC' } });
  }
  async createDepot(dto: DepotDto, actor: AuthUser) {
    if (await this.depots.exists({ where: { code: dto.code } })) throw AppError.exists('depot', 'code');
    if (dto.isCentral && (await this.depots.exists({ where: { isCentral: true } })))
      throw AppError.hierarchy('Only one central warehouse is allowed.');
    return this.createAudited('depot', this.depots, dto, actor);
  }
  async updateDepot(id: string, dto: UpdateDepotDto, actor: AuthUser) {
    if (dto.isCentral) {
      const central = await this.depots.findOne({ where: { isCentral: true } });
      if (central && central.id !== id) throw AppError.hierarchy('Only one central warehouse is allowed.');
    }
    return this.updateAudited('depot', this.depots, id, dto, actor);
  }

  // ---------- distributors ----------
  private async checkDistributorLinks(zoneId: string, depotId: string, soUserId?: string | null) {
    if (!(await this.zones.exists({ where: { id: zoneId } }))) throw AppError.notFound('zone');
    if (!(await this.depots.exists({ where: { id: depotId } }))) throw AppError.notFound('depot');
    if (soUserId) {
      const so = await this.users.findOne({ where: { id: soUserId } });
      if (!so || so.role.code !== 'so') throw AppError.hierarchy('Selected Sales Officer is not an SO.');
      if (so.zoneId !== zoneId) throw AppError.hierarchy('Sales Officer belongs to another zone.');
    }
  }

  async listDistributors(q: DistributorQuery, user: AuthUser) {
    const qb = this.distributors.createQueryBuilder('d').orderBy('d.code', 'ASC');
    this.scope.applyToDistributors(qb, user);
    if (q.zoneId) qb.andWhere('d.zone_id = :zoneId', { zoneId: q.zoneId });
    if (q.soUserId) qb.andWhere('d.so_user_id = :soUserId', { soUserId: q.soUserId });
    if (q.depotId) qb.andWhere('d.depot_id = :depotId', { depotId: q.depotId });
    if (q.status) qb.andWhere('d.status = :status', { status: q.status });
    if (q.q) qb.andWhere('(d.code ILIKE :q OR d.business_name ILIKE :q OR d.owner_name ILIKE :q OR d.phone ILIKE :q)', { q: `%${q.q}%` });
    qb.addSelect(
      `(SELECT COALESCE(SUM(e.debit - e.credit),0) FROM ledger_entries e WHERE e.account_type='distributor' AND e.account_id = d.id)`,
      'balance',
    );
    const total = await qb.getCount();
    const { entities, raw } = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getRawAndEntities();
    const balances = new Map(raw.map((r: any) => [r.d_id, Number(r.balance)]));
    return pageOf(entities.map((d) => ({ ...withRupees(d), balance: toRupees(balances.get(d.id) ?? 0) })), total, q);
  }

  async getDistributor(id: string, user: AuthUser) {
    await this.scope.assertDistributor(user, id);
    return withRupees(await this.distributors.findOneByOrFail({ id }));
  }

  async createDistributor(dto: DistributorDto, actor: AuthUser) {
    if (await this.distributors.exists({ where: { code: dto.code } })) throw AppError.exists('distributor', 'code');
    await this.checkDistributorLinks(dto.zoneId, dto.depotId, dto.soUserId);
    const creditMode = dto.creditMode ?? (await this.settings.get<'off'>('credit.default_mode_distributor'));
    const saved = await this.createAudited(
      'distributor',
      this.distributors,
      { ...dto, creditMode, creditLimit: toPaisa(dto.creditLimit ?? 0) } as Partial<Distributor>,
      actor,
    );
    return withRupees(saved);
  }

  async updateDistributor(id: string, dto: UpdateDistributorDto, actor: AuthUser) {
    const cur = await this.distributors.findOneBy({ id });
    if (!cur) throw AppError.notFound('distributor');
    if (dto.code && dto.code !== cur.code && (await this.distributors.exists({ where: { code: dto.code } })))
      throw AppError.exists('distributor', 'code');
    await this.checkDistributorLinks(dto.zoneId ?? cur.zoneId, dto.depotId ?? cur.depotId, dto.soUserId === undefined ? cur.soUserId : dto.soUserId);
    const data: Partial<Distributor> = { ...(dto as Partial<Distributor>) };
    if (dto.creditLimit !== undefined) data.creditLimit = toPaisa(dto.creditLimit);
    return withRupees(await this.updateAudited('distributor', this.distributors, id, data, actor));
  }

  // ---------- routes ----------
  private async checkSalesman(distributorId: string, salesmanUserId?: string | null) {
    if (!salesmanUserId) return;
    const s = await this.users.findOne({ where: { id: salesmanUserId } });
    if (!s || s.role.code !== 'salesman' || s.distributorId !== distributorId)
      throw AppError.hierarchy('Salesman must belong to this distributor.');
  }

  /** Distributor users may manage only their own routes; office (routes.manage + all scope) may manage any. */
  private async assertCanManage(user: AuthUser, distributorId: string) {
    await this.scope.assertDistributor(user, distributorId);
  }

  async listRoutes(distributorId: string, user: AuthUser) {
    await this.scope.assertDistributor(user, distributorId);
    const qb = this.routes
      .createQueryBuilder('r')
      .where('r.distributor_id = :distributorId', { distributorId })
      .orderBy('r.code', 'ASC');
    if (user.scope === 'salesman') qb.andWhere('r.salesman_user_id = :me', { me: user.id });
    const rows = await qb.getMany();
    const counts = await this.shops
      .createQueryBuilder('s')
      .select('s.route_id', 'routeId')
      .addSelect('COUNT(*)', 'n')
      .where('s.distributor_id = :distributorId', { distributorId })
      .groupBy('s.route_id')
      .getRawMany<{ routeId: string; n: string }>();
    const map = new Map(counts.map((c) => [c.routeId, Number(c.n)]));
    return rows.map((r) => ({ ...r, shopCount: map.get(r.id) ?? 0 }));
  }

  async createRoute(distributorId: string, dto: RouteDto, actor: AuthUser) {
    await this.assertCanManage(actor, distributorId);
    if (await this.routes.exists({ where: { distributorId, code: dto.code } })) throw AppError.exists('route', 'code');
    await this.checkSalesman(distributorId, dto.salesmanUserId);
    return this.createAudited('route', this.routes, { ...dto, weekdays: [...new Set(dto.weekdays)].sort(), distributorId }, actor);
  }

  async updateRoute(id: string, dto: UpdateRouteDto, actor: AuthUser) {
    const cur = await this.routes.findOneBy({ id });
    if (!cur) throw AppError.notFound('route');
    await this.assertCanManage(actor, cur.distributorId);
    if (dto.code && dto.code !== cur.code && (await this.routes.exists({ where: { distributorId: cur.distributorId, code: dto.code } })))
      throw AppError.exists('route', 'code');
    await this.checkSalesman(cur.distributorId, dto.salesmanUserId);
    const data: Partial<RouteEntity> = { ...dto };
    if (dto.weekdays) data.weekdays = [...new Set(dto.weekdays)].sort();
    return this.updateAudited('route', this.routes, id, data, actor);
  }

  // ---------- shops ----------
  async nextShopCode(m = this.ds.manager): Promise<string> {
    const [{ n }] = await m.query(`SELECT nextval('shop_code_seq') AS n`);
    return `SH${String(n).padStart(6, '0')}`;
  }

  private async checkShopRoute(distributorId: string, routeId?: string | null) {
    if (!routeId) return;
    const r = await this.routes.findOneBy({ id: routeId });
    if (!r || r.distributorId !== distributorId) throw AppError.hierarchy('Route must belong to the same distributor.');
  }

  async lastVisitOrder(distributorId: string, routeId: string | null): Promise<number> {
    const qb = this.shops.createQueryBuilder('s').select('COALESCE(MAX(s.visit_order), 0)', 'max');
    if (routeId) qb.where('s.route_id = :routeId', { routeId });
    else qb.where('s.route_id IS NULL AND s.distributor_id = :distributorId', { distributorId });
    const { max } = (await qb.getRawOne()) as { max: string };
    return Number(max);
  }

  async listShops(q: ShopQuery, user: AuthUser) {
    const qb = this.shops.createQueryBuilder('s').orderBy('s.route_id', 'ASC').addOrderBy('s.visit_order', 'ASC').addOrderBy('s.code', 'ASC');
    this.scope.applyByDistributorId(qb, user, 's.distributor_id');
    if (user.scope === 'salesman')
      qb.andWhere('s.route_id IN (SELECT r.id FROM routes r WHERE r.salesman_user_id = :me)', { me: user.id });
    if (q.distributorId) qb.andWhere('s.distributor_id = :d', { d: q.distributorId });
    if (q.routeId) qb.andWhere('s.route_id = :r', { r: q.routeId });
    if (q.status) qb.andWhere('s.status = :st', { st: q.status });
    if (q.q) qb.andWhere('(s.code ILIKE :q OR s.shop_name ILIKE :q OR s.owner_name ILIKE :q OR s.phone ILIKE :q)', { q: `%${q.q}%` });
    qb.addSelect(
      `(SELECT COALESCE(SUM(e.debit - e.credit),0) FROM ledger_entries e WHERE e.account_type='shop' AND e.account_id = s.id)`,
      'balance',
    ).addSelect(`(SELECT r.code FROM routes r WHERE r.id = s.route_id)`, 'route_code');
    const total = await qb.getCount();
    const { entities, raw } = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getRawAndEntities();
    const extra = new Map(raw.map((r: any) => [r.s_id, { balance: Number(r.balance), routeCode: r.route_code as string | null }]));
    return pageOf(
      entities.map((s) => ({ ...withRupees(s), balance: toRupees(extra.get(s.id)?.balance ?? 0), routeCode: extra.get(s.id)?.routeCode ?? null })),
      total,
      q,
    );
  }

  async getShop(id: string, user: AuthUser) {
    const s = await this.shops.findOneBy({ id });
    if (!s) throw AppError.notFound('shop');
    await this.scope.assertDistributor(user, s.distributorId);
    return withRupees(s);
  }

  async createShop(dto: ShopDto, actor: AuthUser) {
    await this.assertCanManage(actor, dto.distributorId);
    await this.checkShopRoute(dto.distributorId, dto.routeId);
    const code = dto.code ?? (await this.nextShopCode());
    if (await this.shops.exists({ where: { code } })) throw AppError.exists('shop', 'code');
    const creditMode = dto.creditMode ?? (await this.settings.get<'off'>('credit.default_mode_shop'));
    // New shops go to the end of the route's visit order unless an order is given.
    const visitOrder = dto.visitOrder ?? (await this.lastVisitOrder(dto.distributorId, dto.routeId ?? null)) + 1;
    const saved = await this.createAudited(
      'shop',
      this.shops,
      { ...dto, code, visitOrder, creditMode, creditLimit: toPaisa(dto.creditLimit ?? 0) } as Partial<Shop>,
      actor,
    );
    return withRupees(saved);
  }

  async updateShop(id: string, dto: UpdateShopDto, actor: AuthUser) {
    const cur = await this.shops.findOneBy({ id });
    if (!cur) throw AppError.notFound('shop');
    await this.assertCanManage(actor, cur.distributorId);
    if (dto.distributorId && dto.distributorId !== cur.distributorId)
      throw AppError.hierarchy('Use Territory Transfer to move shops to another distributor.');
    if (dto.code && dto.code !== cur.code && (await this.shops.exists({ where: { code: dto.code } }))) throw AppError.exists('shop', 'code');
    await this.checkShopRoute(cur.distributorId, dto.routeId);
    const data: Partial<Shop> = { ...(dto as Partial<Shop>) };
    if (dto.creditLimit !== undefined) data.creditLimit = toPaisa(dto.creditLimit);
    return withRupees(await this.updateAudited('shop', this.shops, id, data, actor));
  }
}
