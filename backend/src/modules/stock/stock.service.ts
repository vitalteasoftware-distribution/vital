import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Batch, LocationKind, StockDoc, StockLocation, StockMovement } from './stock.entities';
import { Depot, Distributor } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { AuditService } from '../audit/audit.service';
import { nextDocNo } from '../numbering/numbering';
import { kgOf, splitQty, today } from '../../common/qty';
import { AdjustmentDto, DistributorCountDto, ProductionInDto, StockQuery } from './stock.dto';
import { ScopeService } from '../org/scope.service';

/** Owner id used for the single, company-wide locations (transit, loss, production). */
export const GLOBAL_OWNER = '00000000-0000-0000-0000-000000000000';
const SINGLETON: LocationKind[] = ['transit', 'loss', 'production', 'market'];
/**
 * Locations where stock may go below zero: outside sources (production, loss, market = the shops),
 * distributor stock until counted, and vehicles, because sales recorded offline must never be lost
 * on sync; the evening day closing finds any difference.
 */
const MAY_GO_NEGATIVE: LocationKind[] = ['production', 'loss', 'market', 'distributor', 'distributor_returns', 'vehicle', 'vehicle_returns'];

export interface MoveInput {
  from: string; // location id
  to: string;
  productId: string;
  batchId: string;
  qty: number; // inner units, > 0
  docType: string;
  docId: string;
  docNo?: string | null;
  reason?: string | null;
  by?: string | null;
}

@Injectable()
export class StockService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(StockMovement) private readonly movements: Repository<StockMovement>,
    @InjectRepository(Batch) private readonly batches: Repository<Batch>,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
  ) {}

  // ---------- locations ----------
  async location(m: EntityManager, kind: LocationKind, ownerId?: string | null): Promise<StockLocation> {
    const owner = SINGLETON.includes(kind) ? GLOBAL_OWNER : ownerId;
    if (!owner) throw new Error(`Location ${kind} needs an owner`);
    await m.query(`INSERT INTO stock_locations (kind, owner_id) VALUES ($1, $2) ON CONFLICT (kind, owner_id) DO NOTHING`, [kind, owner]);
    return m.getRepository(StockLocation).findOneOrFail({ where: { kind, ownerId: owner } });
  }

  private async describe(m: EntityManager, loc: StockLocation): Promise<string> {
    if (loc.kind.startsWith('depot')) {
      const d = await m.getRepository(Depot).findOneBy({ id: loc.ownerId! });
      return `${d?.nameEn ?? 'depot'}${loc.kind === 'depot_returns' ? ' (returns)' : ''}`;
    }
    if (loc.kind.startsWith('distributor')) {
      const d = await m.getRepository(Distributor).findOneBy({ id: loc.ownerId! });
      return `${d?.code ?? 'distributor'}${loc.kind === 'distributor_returns' ? ' (returns)' : ''}`;
    }
    return loc.kind;
  }

  // ---------- quantities ----------
  async available(m: EntityManager, locationId: string, productId: string, batchId?: string): Promise<number> {
    const qb = m
      .getRepository(StockMovement)
      .createQueryBuilder('s')
      .select('COALESCE(SUM(s.qty), 0)', 'q')
      .where('s.location_id = :locationId AND s.product_id = :productId', { locationId, productId });
    if (batchId) qb.andWhere('s.batch_id = :batchId', { batchId });
    const { q } = (await qb.getRawOne()) as { q: string };
    return Number(q);
  }

  /** Serialises changes to one product at one location (prevents two dispatches taking the same cartons). */
  private async lock(m: EntityManager, locationId: string, productId: string) {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${locationId}:${productId}`]);
  }

  /** Moves stock between two locations as a pair of ledger rows. Must run inside a transaction. */
  async move(m: EntityManager, i: MoveInput) {
    if (!(i.qty > 0)) throw new Error('Move quantity must be positive');
    const from = await m.getRepository(StockLocation).findOneByOrFail({ id: i.from });
    if (!MAY_GO_NEGATIVE.includes(from.kind)) {
      await this.lock(m, i.from, i.productId);
      const avail = await this.available(m, i.from, i.productId, i.batchId);
      if (avail < i.qty) await this.throwShort(m, from, i.productId, i.qty, avail);
    }
    const base = { productId: i.productId, batchId: i.batchId, docType: i.docType, docId: i.docId, docNo: i.docNo ?? null, reason: i.reason ?? null, createdBy: i.by ?? null };
    await m.getRepository(StockMovement).insert([
      { ...base, locationId: i.from, qty: -i.qty },
      { ...base, locationId: i.to, qty: i.qty },
    ]);
  }

  private async throwShort(m: EntityManager, loc: StockLocation, productId: string, need: number, available: number): Promise<never> {
    const p = await m.getRepository(Product).findOneByOrFail({ id: productId });
    const fmt = (q: number) => {
      const s = splitQty(q, p.innerPerOuter);
      return s.inner ? `${s.outer} ${p.outerUnit} + ${s.inner} ${p.innerUnit}` : `${s.outer} ${p.outerUnit}`;
    };
    throw new AppError('INSUFFICIENT_STOCK', HttpStatus.CONFLICT, {
      product: p.nameEn,
      location: await this.describe(m, loc),
      need: fmt(need),
      available: fmt(Math.max(available, 0)),
    });
  }

  /**
   * Picks batches oldest-expiry-first (FEFO) for the quantity, skipping expired batches.
   * Locks the product at the location so the result stays valid until the transaction ends.
   */
  async pickFefo(m: EntityManager, locationId: string, productId: string, qty: number, unit = 1): Promise<Array<{ batchId: string; qty: number }>> {
    await this.lock(m, locationId, productId);
    const rows: Array<{ batch_id: string; q: string }> = await m.query(
      `SELECT s.batch_id, SUM(s.qty) AS q FROM stock_movements s JOIN batches b ON b.id = s.batch_id
       WHERE s.location_id = $1 AND s.product_id = $2 AND b.expiry_date >= $3
       GROUP BY s.batch_id, b.expiry_date, b.batch_no HAVING SUM(s.qty) > 0
       ORDER BY b.expiry_date ASC, b.batch_no ASC`,
      [locationId, productId, today()],
    );
    const picks: Array<{ batchId: string; qty: number }> = [];
    let left = qty;
    for (const r of rows) {
      if (left <= 0) break;
      // With unit > 1 only whole cartons/bags are taken from each batch.
      const take = Math.min(left, Math.floor(Number(r.q) / unit) * unit);
      if (take <= 0) continue;
      picks.push({ batchId: r.batch_id, qty: take });
      left -= take;
    }
    if (left > 0) {
      const loc = await m.getRepository(StockLocation).findOneByOrFail({ id: locationId });
      await this.throwShort(m, loc, productId, qty, qty - left);
    }
    return picks;
  }

  // ---------- documents ----------
  private async assertDepot(user: AuthUser, depotId: string) {
    if (!(await this.ds.getRepository(Depot).exists({ where: { id: depotId } }))) throw AppError.notFound('depot');
    if (user.scope === 'depot' && user.depotId !== depotId) throw AppError.outOfScope();
  }

  /** Stock received from production into a depot (normally the central warehouse). */
  async productionIn(dto: ProductionInDto, user: AuthUser) {
    await this.assertDepot(user, dto.depotId);
    if (!dto.lines.length) throw new AppError('EMPTY_LINES', 422);
    return this.ds.transaction(async (m) => {
      const doc = await m.getRepository(StockDoc).save(
        m.getRepository(StockDoc).create({
          docNo: await nextDocNo(m, 'GRN'),
          type: 'production_in',
          depotId: dto.depotId,
          docDate: dto.docDate ?? today(),
          note: dto.note ?? null,
          createdBy: user.id,
        }),
      );
      const src = await this.location(m, 'production');
      const dest = await this.location(m, 'depot', dto.depotId);
      for (const l of dto.lines) {
        const p = await m.getRepository(Product).findOneBy({ id: l.productId });
        if (!p) throw AppError.notFound('product');
        const batch = await this.findOrCreateBatch(m, p, l.batchNo, l.expiryDate, l.mfgDate);
        await this.move(m, {
          from: src.id, to: dest.id, productId: p.id, batchId: batch.id,
          qty: l.qtyOuter * p.innerPerOuter, docType: 'production_in', docId: doc.id, docNo: doc.docNo, by: user.id,
        });
      }
      await this.audit.log({ actor: user, action: 'create', entity: 'stock_doc', entityId: doc.id, after: { ...doc, lines: dto.lines } }, m);
      return doc;
    });
  }

  async findOrCreateBatch(m: EntityManager, p: Product, batchNo: string, expiryDate: string, mfgDate?: string) {
    const repo = m.getRepository(Batch);
    const existing = await repo.findOne({ where: { productId: p.id, batchNo } });
    if (existing) {
      if (existing.expiryDate !== expiryDate)
        throw new AppError('BATCH_EXPIRY_MISMATCH', 422, { batch: batchNo, product: p.nameEn, expiry: existing.expiryDate });
      return existing;
    }
    return repo.save(repo.create({ productId: p.id, batchNo, expiryDate, mfgDate: mfgDate ?? null }));
  }

  /**
   * count:     counted difference (+ found / - missing) against the loss account
   * damage:    saleable -> returns store (found damaged in the warehouse)
   * write_off: returns store -> loss (destroyed)
   */
  async adjust(dto: AdjustmentDto, user: AuthUser) {
    await this.assertDepot(user, dto.depotId);
    if (!dto.lines.length) throw new AppError('EMPTY_LINES', 422);
    if (!dto.reason?.trim()) throw new AppError('REASON_REQUIRED', 422);
    return this.ds.transaction(async (m) => {
      const doc = await m.getRepository(StockDoc).save(
        m.getRepository(StockDoc).create({
          docNo: await nextDocNo(m, 'ADJ'),
          type: 'adjustment',
          depotId: dto.depotId,
          docDate: today(),
          note: `${dto.type}: ${dto.reason}`,
          createdBy: user.id,
        }),
      );
      const main = await this.location(m, 'depot', dto.depotId);
      const returns = await this.location(m, 'depot_returns', dto.depotId);
      const loss = await this.location(m, 'loss');
      for (const l of dto.lines) {
        const p = await m.getRepository(Product).findOneBy({ id: l.productId });
        if (!p) throw AppError.notFound('product');
        if (!(await m.getRepository(Batch).exists({ where: { id: l.batchId, productId: p.id } }))) throw AppError.notFound('batch');
        const qty = (l.qtyOuter ?? 0) * p.innerPerOuter + (l.qtyInner ?? 0);
        if (qty === 0) continue;
        let from: string, to: string;
        if (dto.type === 'count') [from, to] = qty > 0 ? [loss.id, main.id] : [main.id, loss.id];
        else if (dto.type === 'damage') [from, to] = [main.id, returns.id];
        else [from, to] = [returns.id, loss.id];
        await this.move(m, {
          from, to, productId: p.id, batchId: l.batchId, qty: Math.abs(qty),
          docType: 'adjustment', docId: doc.id, docNo: doc.docNo, reason: `${dto.type}: ${dto.reason}`, by: user.id,
        });
      }
      await this.audit.log({ actor: user, action: 'create', entity: 'stock_doc', entityId: doc.id, after: { ...doc, lines: dto.lines } }, m);
      return doc;
    });
  }

  /**
   * A distributor's physical count. Each product's difference is booked against the loss account:
   * extra stock goes into an OPENING batch (stock that existed before the system), missing stock is
   * taken oldest-expiry first. Products not listed are not changed.
   */
  async countDistributor(dto: DistributorCountDto, user: AuthUser) {
    await this.scope.assertDistributor(user, dto.distributorId);
    if (!dto.lines.length) throw new AppError('EMPTY_LINES', 422);
    return this.ds.transaction(async (m) => {
      const doc = await m.getRepository(StockDoc).save(
        m.getRepository(StockDoc).create({
          docNo: await nextDocNo(m, 'CNT'), type: 'distributor_count', depotId: null, distributorId: dto.distributorId,
          docDate: today(), note: dto.note ?? null, createdBy: user.id,
        }),
      );
      const loc = await this.location(m, 'distributor', dto.distributorId);
      const loss = await this.location(m, 'loss');
      const changes: Array<{ productId: string; system: number; counted: number }> = [];
      for (const l of dto.lines) {
        const p = await m.getRepository(Product).findOneBy({ id: l.productId });
        if (!p) throw AppError.notFound('product');
        await this.lock(m, loc.id, p.id);
        const system = await this.available(m, loc.id, p.id);
        const counted = l.qtyOuter * p.innerPerOuter + l.qtyInner;
        const diff = counted - system;
        changes.push({ productId: p.id, system, counted });
        if (diff > 0) {
          const batch = await this.findOrCreateBatch(m, p, 'OPENING', '2099-12-31');
          await this.move(m, { from: loss.id, to: loc.id, productId: p.id, batchId: batch.id, qty: diff, docType: 'count', docId: doc.id, docNo: doc.docNo, reason: 'Count: extra', by: user.id });
        } else if (diff < 0) {
          let left = -diff;
          const rows: Array<{ batch_id: string; q: string }> = await m.query(
            `SELECT s.batch_id, SUM(s.qty) AS q FROM stock_movements s JOIN batches b ON b.id = s.batch_id
             WHERE s.location_id = $1 AND s.product_id = $2 GROUP BY s.batch_id, b.expiry_date HAVING SUM(s.qty) > 0 ORDER BY b.expiry_date`,
            [loc.id, p.id],
          );
          for (const r of rows) {
            if (left <= 0) break;
            const take = Math.min(left, Number(r.q));
            await this.move(m, { from: loc.id, to: loss.id, productId: p.id, batchId: r.batch_id, qty: take, docType: 'count', docId: doc.id, docNo: doc.docNo, reason: 'Count: missing', by: user.id });
            left -= take;
          }
        }
      }
      await this.audit.log({ actor: user, action: 'count', entity: 'stock_doc', entityId: doc.id, after: { distributorId: dto.distributorId, changes } }, m);
      return { ...doc, changes };
    });
  }

  // ---------- views ----------
  /** Visible locations for the user: office sees all; depot keeper own depot; distributor-side users their distributors. */
  private scopeSql(user: AuthUser): { sql: string; params: unknown[] } {
    switch (user.scope) {
      case 'all':
        return { sql: 'TRUE', params: [] };
      case 'depot':
        return { sql: `(l.kind IN ('depot','depot_returns') AND l.owner_id = $X)`, params: [user.depotId] };
      case 'zone':
        return { sql: `(l.kind IN ('distributor','distributor_returns') AND l.owner_id IN (SELECT id FROM distributors WHERE zone_id = $X))`, params: [user.zoneId] };
      case 'so':
        return { sql: `(l.kind IN ('distributor','distributor_returns') AND l.owner_id IN (SELECT id FROM distributors WHERE so_user_id = $X))`, params: [user.id] };
      default:
        return { sql: `(l.kind IN ('distributor','distributor_returns') AND l.owner_id = $X)`, params: [user.distributorId] };
    }
  }

  /** Stock on hand grouped by location and product (optionally by batch). */
  async onHand(q: StockQuery, user: AuthUser) {
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const scope = this.scopeSql(user);
    let where = scope.sql;
    for (const v of scope.params) where = where.replace('$X', p(v));
    if (q.kind) where += ` AND l.kind = ${p(q.kind)}`;
    else where += ` AND l.kind IN ('depot','depot_returns','distributor','distributor_returns')`;
    if (q.ownerId) where += ` AND l.owner_id = ${p(q.ownerId)}`;
    if (q.productId) where += ` AND s.product_id = ${p(q.productId)}`;
    const byBatch = q.byBatch === 'true';
    const rows: any[] = await this.ds.query(
      `SELECT l.id AS location_id, l.kind, l.owner_id, s.product_id, ${byBatch ? 's.batch_id, b.batch_no, b.expiry_date,' : ''}
              SUM(s.qty)::int AS qty
       FROM stock_movements s JOIN stock_locations l ON l.id = s.location_id ${byBatch ? 'JOIN batches b ON b.id = s.batch_id' : ''}
       WHERE ${where}
       GROUP BY l.id, l.kind, l.owner_id, s.product_id ${byBatch ? ', s.batch_id, b.batch_no, b.expiry_date' : ''}
       HAVING SUM(s.qty) <> 0
       ORDER BY l.kind, l.owner_id ${byBatch ? ', b.expiry_date' : ''}`,
      params,
    );
    return this.decorate(rows);
  }

  async decorate<T extends { product_id: string; qty: number }>(rows: T[]) {
    const ids = [...new Set(rows.map((r) => r.product_id))];
    const products = ids.length ? await this.ds.getRepository(Product).find({ where: { id: In(ids) } }) : [];
    const pm = new Map(products.map((x) => [x.id, x]));
    return rows.map((r: any) => {
      const pr = pm.get(r.product_id)!;
      const split = splitQty(r.qty, pr.innerPerOuter);
      return {
        locationId: r.location_id,
        kind: r.kind,
        ownerId: r.owner_id,
        productId: r.product_id,
        productCode: pr.code,
        productName: pr.nameEn,
        productNameUr: pr.nameUr,
        outerUnit: pr.outerUnit,
        innerUnit: pr.innerUnit,
        batchId: r.batch_id,
        batchNo: r.batch_no,
        expiryDate: r.expiry_date,
        qty: r.qty,
        outer: split.outer,
        inner: split.inner,
        kg: kgOf(r.qty, pr.innerWeightG),
      };
    });
  }

  /** Saleable batches at company depots expiring within N days (default from settings). */
  async nearExpiry(days: number, user: AuthUser) {
    const params: unknown[] = [days];
    let scope = '';
    if (user.scope === 'depot') {
      params.push(user.depotId);
      scope = 'AND l.owner_id = $2';
    } else if (user.scope !== 'all') return [];
    const rows = await this.ds.query(
      `SELECT l.id AS location_id, l.kind, l.owner_id, s.product_id, s.batch_id, b.batch_no, b.expiry_date, SUM(s.qty)::int AS qty
       FROM stock_movements s JOIN stock_locations l ON l.id = s.location_id JOIN batches b ON b.id = s.batch_id
       WHERE l.kind = 'depot' AND b.expiry_date <= (CURRENT_DATE + $1::int) ${scope}
       GROUP BY l.id, l.kind, l.owner_id, s.product_id, s.batch_id, b.batch_no, b.expiry_date
       HAVING SUM(s.qty) > 0 ORDER BY b.expiry_date`,
      params,
    );
    return this.decorate(rows);
  }

  async movementsOf(locationId: string, productId: string | undefined, from: string | undefined, to: string | undefined) {
    const qb = this.movements
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.batch', 'b')
      .where('s.location_id = :locationId', { locationId })
      .orderBy('s.id', 'DESC')
      .take(1000);
    if (productId) qb.andWhere('s.product_id = :productId', { productId });
    if (from) qb.andWhere('s.created_at >= :from', { from });
    if (to) qb.andWhere(`s.created_at < (CAST(:to AS date) + interval '1 day')`, { to });
    return qb.getMany();
  }

  batchesOf(productId: string) {
    return this.batches.find({ where: { productId }, order: { expiryDate: 'ASC' } });
  }
}
