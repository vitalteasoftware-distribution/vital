import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Claim, ClaimLine, ClaimStatus } from './claim.entities';
import { Distributor } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { Batch } from '../stock/stock.entities';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { ProductsService } from '../products/products.service';
import { StockService } from '../stock/stock.service';
import { FilesService } from '../files/files.service';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { nextDocNo } from '../numbering/numbering';
import { PageQuery, pageOf } from '../../common/pagination';
import { toPaisa, toRupees } from '../../common/money';
import { splitQty, today } from '../../common/qty';

export class ReturnLineDto {
  @IsUUID() productId: string;
  @IsString() @IsNotEmpty() @MaxLength(40) batchNo: string;
  @IsOptional() @IsInt() @Min(0) qtyOuter?: number;
  @IsOptional() @IsInt() @Min(0) qtyInner?: number;
  @IsIn(['damaged', 'expired']) reason: 'damaged' | 'expired';
  @IsOptional() @IsString() @MaxLength(250) description?: string;
}
export class CreateReturnClaimDto {
  @IsUUID() distributorId: string;
  @IsOptional() @IsUUID() depotId?: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID('all', { each: true }) photoFileIds?: string[];
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ReturnLineDto) lines: ReturnLineDto[];
}
export class ReceiveClaimLineDto {
  @IsUUID() lineId: string;
  /** Inner units received. */
  @IsInt() @Min(0) qtyReceived: number;
}
export class ReceiveClaimDto {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ReceiveClaimLineDto) lines?: ReceiveClaimLineDto[];
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
export class ApproveLineDto {
  @IsUUID() lineId: string;
  /** Rupees approved for this line (0 = rejected). */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) approvedAmount: number;
  @IsOptional() @IsString() @MaxLength(250) rejectReason?: string;
}
export class ApproveClaimDto {
  /** Omit to approve every line in full. */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ApproveLineDto) lines?: ApproveLineDto[];
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
export class ZmSoClaimDto {
  @IsUUID() distributorId: string;
  /** YYYY-MM */
  @IsString() @MaxLength(7) month: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
export class ClaimQuery extends PageQuery {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() type?: string;
  @IsOptional() @IsUUID() distributorId?: string;
}

const invalid = (status: string) => new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'claim', status });

@Injectable()
export class ClaimsService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Claim) private readonly repo: Repository<Claim>,
    private readonly products: ProductsService,
    private readonly stock: StockService,
    private readonly files: FilesService,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
  ) {}

  private history(c: Claim, status: ClaimStatus, user: AuthUser, note?: string) {
    return [...c.statusHistory, { status, at: new Date().toISOString(), by: user.id, ...(note ? { note } : {}) }];
  }

  /** Return of damaged/expired stock; valued at today's distributor price per pack/sachet. */
  /**
   * Month-end ZM/SO discount claim (SRS 9.4): every confirmed ZM/SO discount of the month for one distributor
   * that is not on a claim yet. Pending discounts must be decided first.
   */
  async zmSoPreview(distributorId: string, month: string, user: AuthUser) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError('VALIDATION_FAILED', 422);
    await this.scope.assertDistributor(user, distributorId);
    const rows: Array<{ id: string; status: string; amount: string; bill_no: string; bill_at: Date; shop: string; shop_ur: string | null; by_id: string; by_name: string; by_name_ur: string | null; by_role: string; percent: string | null; note: string | null }> = await this.ds.query(
      `SELECT d.id, d.status, d.amount, b.bill_no, b.bill_at, s.shop_name AS shop, s.shop_name_ur AS shop_ur, u.id AS by_id, u.full_name AS by_name, u.full_name_ur AS by_name_ur,
              r.code AS by_role, d.percent, d.note
         FROM bill_discounts d JOIN shop_bills b ON b.id = d.bill_id JOIN shops s ON s.id = b.shop_id JOIN users u ON u.id = d.authorised_by JOIN roles r ON r.id = u.role_id
        WHERE d.type = 'zm_so' AND d.claim_id IS NULL AND b.distributor_id = $1 AND to_char(b.bill_at + interval '5 hours', 'YYYY-MM') = $2
        ORDER BY b.bill_at`,
      [distributorId, month],
    );
    const claimable = rows.filter((r) => r.status === 'confirmed' || r.status === 'applied');
    const lines = claimable.map((r) => ({
      discountId: r.id, date: new Date(r.bill_at.getTime() + 5 * 3600_000).toISOString().slice(0, 10), billNo: r.bill_no, shop: r.shop, shopUr: r.shop_ur,
      authorisedBy: { id: r.by_id, name: r.by_name, nameUr: r.by_name_ur, role: r.by_role }, percent: r.percent === null ? null : Number(r.percent), note: r.note, amount: toRupees(Number(r.amount)),
    }));
    const sumOf = (role: string) => Math.round(lines.filter((l) => l.authorisedBy.role === role).reduce((a, l) => a + l.amount, 0) * 100) / 100;
    return {
      distributorId, month, lines,
      pending: rows.filter((r) => r.status === 'pending').length,
      rejected: rows.filter((r) => r.status === 'rejected').length,
      subtotals: { so: sumOf('so'), zm: sumOf('zm') },
      total: Math.round(lines.reduce((a, l) => a + l.amount, 0) * 100) / 100,
    };
  }

  async createZmSo(dto: ZmSoClaimDto, user: AuthUser) {
    const pv = await this.zmSoPreview(dto.distributorId, dto.month, user);
    if (pv.pending > 0) throw new AppError('PENDING_DISCOUNTS', 409, { n: pv.pending });
    if (!pv.lines.length) throw new AppError('EMPTY_LINES', 422);
    const id = await this.ds.transaction(async (m) => {
      const d = await m.getRepository(Distributor).findOneByOrFail({ id: dto.distributorId });
      const claim = await m.getRepository(Claim).save(
        m.getRepository(Claim).create({
          claimNo: await nextDocNo(m, 'CLM'), type: 'zm_so_discount', distributorId: d.id, depotId: d.depotId, status: 'submitted', claimDate: today(),
          claimedAmount: toPaisa(pv.total), refType: 'month', note: [dto.month, dto.note].filter(Boolean).join(' · '),
          statusHistory: [{ status: 'submitted', at: new Date().toISOString(), by: user.id }], createdBy: user.id,
        }),
      );
      await m.getRepository(ClaimLine).insert(
        pv.lines.map((l) => ({
          claimId: claim.id, qtyInner: 0, reason: l.authorisedBy.role, amount: toPaisa(l.amount),
          description: `${l.date} · ${l.billNo} · ${l.shop} · ${l.authorisedBy.role.toUpperCase()} ${l.authorisedBy.name}${l.percent != null ? ` · ${l.percent}%` : ''}`,
        })),
      );
      // A discount goes on one claim only; guard against two SOs claiming at the same moment.
      const res = await m.query(`UPDATE bill_discounts SET claim_id = $1 WHERE id = ANY($2) AND claim_id IS NULL`, [claim.id, pv.lines.map((l) => l.discountId)]);
      if ((Array.isArray(res) ? res[1] : res) !== pv.lines.length) throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'claim', status: 'changed' });
      await this.audit.log({ actor: user, action: 'create', entity: 'claim', entityId: claim.id, after: { type: 'zm_so_discount', month: dto.month, total: pv.total, lines: pv.lines.length } }, m);
      return claim.id;
    });
    return this.get(id, user);
  }

  async createReturn(dto: CreateReturnClaimDto, user: AuthUser) {
    await this.scope.assertDistributor(user, dto.distributorId);
    if (!dto.lines.length) throw new AppError('EMPTY_LINES', 422);
    for (const f of dto.photoFileIds ?? []) await this.files.assertUsable(f, user);
    const id = await this.ds.transaction(async (m) => {
      const d = await m.getRepository(Distributor).findOneByOrFail({ id: dto.distributorId });
      const date = today();
      const prices = await this.products.pricesOn([...new Set(dto.lines.map((l) => l.productId))], date);
      const lines: Array<Partial<ClaimLine>> = [];
      for (const l of dto.lines) {
        const p = await m.getRepository(Product).findOneBy({ id: l.productId });
        if (!p) throw AppError.notFound('product');
        const batch = await m.getRepository(Batch).findOne({ where: { productId: p.id, batchNo: l.batchNo } });
        if (!batch) throw AppError.notFound('batch');
        const qty = (l.qtyOuter ?? 0) * p.innerPerOuter + (l.qtyInner ?? 0);
        if (qty <= 0) throw new AppError('EMPTY_LINES', 422);
        const price = prices.get(p.id);
        if (!price) throw new AppError('NO_PRICE', 422, { product: p.nameEn, date });
        lines.push({ productId: p.id, batchId: batch.id, qtyInner: qty, reason: l.reason, description: l.description ?? null, amount: Math.round((price.distributorPrice * qty) / p.innerPerOuter) });
      }
      const claim = await m.getRepository(Claim).save(
        m.getRepository(Claim).create({
          claimNo: await nextDocNo(m, 'CLM'),
          type: 'return',
          distributorId: d.id,
          depotId: dto.depotId ?? d.depotId,
          status: 'submitted',
          claimDate: date,
          claimedAmount: lines.reduce((a, l) => a + l.amount!, 0),
          photoFileIds: dto.photoFileIds ?? [],
          note: dto.note ?? null,
          statusHistory: [{ status: 'submitted', at: new Date().toISOString(), by: user.id }],
          createdBy: user.id,
        }),
      );
      await m.getRepository(ClaimLine).insert(lines.map((l) => ({ ...l, claimId: claim.id })));
      await this.audit.log({ actor: user, action: 'create', entity: 'claim', entityId: claim.id, after: { ...claim, lines: dto.lines } }, m);
      return claim.id;
    });
    return this.get(id, user);
  }

  private async lock(m: EntityManager, id: string, user: AuthUser) {
    const c = await m.getRepository(Claim).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!c) throw AppError.notFound('claim');
    await this.scope.assertDistributor(user, c.distributorId);
    return c;
  }

  /** The Sales Officer checks the stock physically. */
  async verify(id: string, note: string | undefined, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const c = await this.lock(m, id, user);
      if (c.status !== 'submitted') throw invalid(c.status);
      await m.getRepository(Claim).update(id, { status: 'verified', statusHistory: this.history(c, 'verified', user, note) });
      await this.audit.log({ actor: user, action: 'verify', entity: 'claim', entityId: id, after: { note } }, m);
    });
    return this.get(id, user);
  }

  /** Returned stock arrives at the depot's returns store (never mixed with saleable stock). */
  async receive(id: string, dto: ReceiveClaimDto, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const c = await this.lock(m, id, user);
      if (c.type !== 'return' || c.status !== 'verified') throw invalid(c.status);
      if (user.scope === 'depot' && c.depotId !== user.depotId) throw AppError.outOfScope();
      const lines = await m.getRepository(ClaimLine).find({ where: { claimId: id } });
      const given = new Map((dto.lines ?? []).map((l) => [l.lineId, l.qtyReceived]));
      const from = await this.stock.location(m, 'distributor', c.distributorId);
      const to = await this.stock.location(m, 'depot_returns', c.depotId!);
      for (const l of lines) {
        const rec = given.has(l.id) ? given.get(l.id)! : l.qtyInner;
        if (rec > l.qtyInner) throw new AppError('QTY_EXCEEDS', 422, { product: l.productId, remaining: l.qtyInner });
        if (rec > 0) await this.stock.move(m, { from: from.id, to: to.id, productId: l.productId!, batchId: l.batchId!, qty: rec, docType: 'return_in', docId: c.id, docNo: c.claimNo, reason: l.reason, by: user.id });
        // Value follows what actually arrived.
        await m.getRepository(ClaimLine).update(l.id, { qtyReceived: rec, amount: Math.round((l.amount * rec) / l.qtyInner) });
      }
      const fresh = await m.getRepository(ClaimLine).find({ where: { claimId: id } });
      await m.getRepository(Claim).update(id, {
        status: 'received',
        claimedAmount: fresh.reduce((a, l) => a + l.amount, 0),
        statusHistory: this.history(c, 'received', user, dto.note),
      });
      await this.audit.log({ actor: user, action: 'receive', entity: 'claim', entityId: id, after: { lines: dto.lines ?? 'all' } }, m);
    });
    return this.get(id, user);
  }

  /** Accounts approve fully or partly; the approved amount is credited to the distributor ledger at once. */
  async approve(id: string, dto: ApproveClaimDto, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const c = await this.lock(m, id, user);
      const ready = c.type === 'return' ? ['received'] : ['submitted', 'verified'];
      if (!ready.includes(c.status)) throw invalid(c.status);
      const lines = await m.getRepository(ClaimLine).find({ where: { claimId: id } });
      const given = new Map((dto.lines ?? []).map((l) => [l.lineId, l]));
      let approved = 0;
      for (const l of lines) {
        const g = given.get(l.id);
        const amt = g ? Math.min(toPaisa(g.approvedAmount), l.amount) : l.amount;
        if (amt < l.amount && !g?.rejectReason?.trim()) throw new AppError('REASON_REQUIRED', 422);
        await m.getRepository(ClaimLine).update(l.id, { approvedAmount: amt, rejectReason: amt < l.amount ? g!.rejectReason! : null });
        approved += amt;
      }
      const label: ClaimStatus = approved === 0 ? 'rejected' : approved < c.claimedAmount ? 'part_approved' : 'approved';
      let history = this.history(c, label, user, dto.note);
      if (approved > 0) {
        await m.getRepository(LedgerEntry).insert({
          accountType: 'distributor', accountId: c.distributorId, entryDate: today(), docType: 'claim', docId: c.id, docNo: c.claimNo,
          debit: 0, credit: approved, narration: `Claim ${c.type.replace('_', ' ')}`, createdBy: user.id,
        });
        history = [...history, { status: 'credited', at: new Date().toISOString(), by: user.id }];
      }
      await m.getRepository(Claim).update(id, { status: approved > 0 ? 'credited' : 'rejected', approvedAmount: approved, statusHistory: history });
      await this.audit.log({ actor: user, action: 'approve', entity: 'claim', entityId: id, after: { approved: toRupees(approved), result: label } }, m);
    });
    return this.get(id, user);
  }

  async list(q: ClaimQuery, user: AuthUser) {
    const qb = this.repo.createQueryBuilder('c').leftJoinAndSelect('c.distributor', 'd').orderBy('c.createdAt', 'DESC');
    this.scope.applyToDistributors(qb, user, 'd');
    if (user.scope === 'depot') qb.andWhere('c.depot_id = :myDepot', { myDepot: user.depotId });
    if (q.status) qb.andWhere('c.status = ANY(:st)', { st: q.status.split(',') });
    if (q.type) qb.andWhere('c.type = :t', { t: q.type });
    if (q.distributorId) qb.andWhere('c.distributor_id = :dist', { dist: q.distributorId });
    if (q.q) qb.andWhere('(c.claim_no ILIKE :q OR d.code ILIKE :q OR d.business_name ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(items.map((c) => this.view(c)), total, q);
  }

  private view(c: Claim) {
    const { distributor, depot, ...rest } = c;
    void depot;
    return {
      ...rest,
      claimedAmount: toRupees(c.claimedAmount),
      approvedAmount: toRupees(c.approvedAmount),
      distributor: distributor ? { id: distributor.id, code: distributor.code, businessName: distributor.businessName, businessNameUr: distributor.businessNameUr } : undefined,
    };
  }

  async get(id: string, user: AuthUser) {
    const c = await this.repo.findOne({ where: { id }, relations: { distributor: true } });
    if (!c) throw AppError.notFound('claim');
    await this.scope.assertDistributor(user, c.distributorId);
    const lines = await this.ds.getRepository(ClaimLine).find({ where: { claimId: id }, relations: { product: true, batch: true } });
    return {
      ...this.view(c),
      lines: lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productCode: l.product?.code,
        productName: l.product?.nameEn,
        productNameUr: l.product?.nameUr,
        outerUnit: l.product?.outerUnit,
        innerUnit: l.product?.innerUnit,
        batchNo: l.batch?.batchNo,
        qtyInner: l.qtyInner,
        qty: l.product ? splitQty(l.qtyInner, l.product.innerPerOuter) : null,
        qtyReceived: l.qtyReceived,
        reason: l.reason,
        description: l.description,
        amount: toRupees(l.amount),
        approvedAmount: l.approvedAmount === null ? null : toRupees(l.approvedAmount),
        rejectReason: l.rejectReason,
      })),
    };
  }

  /** For the approval screen: claims waiting for each step. */
  async counts(user: AuthUser) {
    const qb = this.repo.createQueryBuilder('c').leftJoin('c.distributor', 'd').select('c.status', 'status').addSelect('COUNT(*)', 'n').groupBy('c.status');
    this.scope.applyToDistributors(qb, user, 'd');
    const rows = await qb.getRawMany<{ status: string; n: string }>();
    return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  }

  async productsByIds(ids: string[]) {
    return ids.length ? this.ds.getRepository(Product).find({ where: { id: In(ids) } }) : [];
  }
}
