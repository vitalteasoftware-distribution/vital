import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { Transfer, TransferLine } from './transfer.entities';
import { Depot } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { StockService } from '../stock/stock.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../../common/app-error';
import { AuthUser } from '../../common/auth-user';
import { nextDocNo } from '../numbering/numbering';
import { PageQuery, pageOf } from '../../common/pagination';
import { kgOf, splitQty } from '../../common/qty';

export class TransferLineDto {
  @IsUUID() productId: string;
  @IsInt() @Min(1) qtyOuter: number;
  /** Optional: a specific batch; otherwise oldest expiry first. */
  @IsOptional() @IsUUID() batchId?: string;
}
export class SendTransferDto {
  @IsUUID() fromDepotId: string;
  @IsUUID() toDepotId: string;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(60) driverName?: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => TransferLineDto) lines: TransferLineDto[];
}
export class ReceiveLineDto {
  @IsUUID() lineId: string;
  /** Inner units actually received. */
  @IsInt() @Min(0) qtyReceived: number;
}
export class ReceiveTransferDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => ReceiveLineDto) lines: ReceiveLineDto[];
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
export class TransferQuery extends PageQuery {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsUUID() depotId?: string;
}

@Injectable()
export class TransfersService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Transfer) private readonly transfers: Repository<Transfer>,
    @InjectRepository(TransferLine) private readonly lines: Repository<TransferLine>,
    private readonly stock: StockService,
    private readonly audit: AuditService,
  ) {}

  private checkScope(user: AuthUser, t: Pick<Transfer, 'fromDepotId' | 'toDepotId'>, side: 'from' | 'to' | 'any') {
    if (user.scope !== 'depot') return;
    const ok = side === 'from' ? t.fromDepotId === user.depotId : side === 'to' ? t.toDepotId === user.depotId : [t.fromDepotId, t.toDepotId].includes(user.depotId!);
    if (!ok) throw AppError.outOfScope();
  }

  async send(dto: SendTransferDto, user: AuthUser) {
    if (dto.fromDepotId === dto.toDepotId) throw new AppError('SAME_DEPOT', 422);
    if (!dto.lines.length) throw new AppError('EMPTY_LINES', 422);
    this.checkScope(user, dto, 'from');
    return this.ds.transaction(async (m) => {
      for (const id of [dto.fromDepotId, dto.toDepotId])
        if (!(await m.getRepository(Depot).exists({ where: { id } }))) throw AppError.notFound('depot');
      const t = await m.getRepository(Transfer).save(
        m.getRepository(Transfer).create({
          transferNo: await nextDocNo(m, 'TRF'),
          fromDepotId: dto.fromDepotId,
          toDepotId: dto.toDepotId,
          status: 'in_transit',
          vehicleNo: dto.vehicleNo ?? null,
          driverName: dto.driverName ?? null,
          note: dto.note ?? null,
          sentBy: user.id,
        }),
      );
      const from = await this.stock.location(m, 'depot', dto.fromDepotId);
      const transit = await this.stock.location(m, 'transit');
      for (const l of dto.lines) {
        const p = await m.getRepository(Product).findOneBy({ id: l.productId });
        if (!p) throw AppError.notFound('product');
        const qty = l.qtyOuter * p.innerPerOuter;
        const picks = l.batchId ? [{ batchId: l.batchId, qty }] : await this.stock.pickFefo(m, from.id, p.id, qty);
        for (const pk of picks) {
          await this.stock.move(m, { from: from.id, to: transit.id, productId: p.id, batchId: pk.batchId, qty: pk.qty, docType: 'transfer', docId: t.id, docNo: t.transferNo, by: user.id });
          await m.getRepository(TransferLine).insert({ transferId: t.id, productId: p.id, batchId: pk.batchId, qtySent: pk.qty });
        }
      }
      await this.audit.log({ actor: user, action: 'create', entity: 'transfer', entityId: t.id, after: { ...t, lines: dto.lines } }, m);
      return t;
    }).then((t) => this.get(t.id, user));
  }

  /** Receiving depot confirms what arrived. Missing quantity is written off to loss and shown as shortage. */
  async receive(id: string, dto: ReceiveTransferDto, user: AuthUser) {
    return this.ds
      .transaction(async (m) => {
        const t = await m.getRepository(Transfer).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!t) throw AppError.notFound('transfer');
        this.checkScope(user, t, 'to');
        if (t.status !== 'in_transit') throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'transfer', status: t.status });
        const lines = await m.getRepository(TransferLine).find({ where: { transferId: id } });
        const given = new Map(dto.lines.map((l) => [l.lineId, l.qtyReceived]));
        const transit = await this.stock.location(m, 'transit');
        const to = await this.stock.location(m, 'depot', t.toDepotId);
        const loss = await this.stock.location(m, 'loss');
        let short = false;
        for (const l of lines) {
          const rec = given.has(l.id) ? given.get(l.id)! : l.qtySent;
          if (rec > l.qtySent) throw new AppError('QTY_EXCEEDS', 422, { product: l.productId, remaining: l.qtySent });
          if (rec > 0) await this.stock.move(m, { from: transit.id, to: to.id, productId: l.productId, batchId: l.batchId, qty: rec, docType: 'transfer_in', docId: t.id, docNo: t.transferNo, by: user.id });
          if (rec < l.qtySent) {
            short = true;
            await this.stock.move(m, { from: transit.id, to: loss.id, productId: l.productId, batchId: l.batchId, qty: l.qtySent - rec, docType: 'transfer_short', docId: t.id, docNo: t.transferNo, reason: dto.note ?? 'Transit shortage', by: user.id });
          }
          await m.getRepository(TransferLine).update(l.id, { qtyReceived: rec });
        }
        await m.getRepository(Transfer).update(id, { status: short ? 'received_short' : 'received', receivedBy: user.id, receivedAt: new Date(), receiveNote: dto.note ?? null });
        await this.audit.log({ actor: user, action: 'receive', entity: 'transfer', entityId: id, after: { status: short ? 'received_short' : 'received', lines: dto.lines } }, m);
      })
      .then(() => this.get(id, user));
  }

  /** Cancel while still in transit: stock goes back to the sending depot. */
  async cancel(id: string, reason: string, user: AuthUser) {
    if (!reason?.trim()) throw new AppError('REASON_REQUIRED', 422);
    return this.ds
      .transaction(async (m) => {
        const t = await m.getRepository(Transfer).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!t) throw AppError.notFound('transfer');
        this.checkScope(user, t, 'from');
        if (t.status !== 'in_transit') throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'transfer', status: t.status });
        const transit = await this.stock.location(m, 'transit');
        const from = await this.stock.location(m, 'depot', t.fromDepotId);
        for (const l of await m.getRepository(TransferLine).find({ where: { transferId: id } }))
          await this.stock.move(m, { from: transit.id, to: from.id, productId: l.productId, batchId: l.batchId, qty: l.qtySent, docType: 'transfer_cancel', docId: t.id, docNo: t.transferNo, reason, by: user.id });
        await m.getRepository(Transfer).update(id, { status: 'cancelled', receiveNote: reason });
        await this.audit.log({ actor: user, action: 'cancel', entity: 'transfer', entityId: id, after: { reason } }, m);
      })
      .then(() => this.get(id, user));
  }

  async list(q: TransferQuery, user: AuthUser) {
    const qb = this.transfers.createQueryBuilder('t').orderBy('t.sent_at', 'DESC');
    if (user.scope === 'depot') qb.andWhere('(t.from_depot_id = :d OR t.to_depot_id = :d)', { d: user.depotId });
    if (q.status) qb.andWhere('t.status = :s', { s: q.status });
    if (q.depotId) qb.andWhere('(t.from_depot_id = :dd OR t.to_depot_id = :dd)', { dd: q.depotId });
    if (q.q) qb.andWhere('t.transfer_no ILIKE :q', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(items, total, q);
  }

  async get(id: string, user: AuthUser) {
    const t = await this.transfers.findOneBy({ id });
    if (!t) throw AppError.notFound('transfer');
    this.checkScope(user, t, 'any');
    const lines = await this.lines.find({ where: { transferId: id }, relations: { product: true, batch: true }, order: { product: { code: 'ASC' }, batch: { expiryDate: 'ASC' } } });
    return {
      ...t,
      lines: lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productCode: l.product!.code,
        productName: l.product!.nameEn,
        productNameUr: l.product!.nameUr,
        batchNo: l.batch!.batchNo,
        expiryDate: l.batch!.expiryDate,
        innerPerOuter: l.product!.innerPerOuter,
        qtySent: l.qtySent,
        qtyReceived: l.qtyReceived,
        sent: splitQty(l.qtySent, l.product!.innerPerOuter),
        kg: kgOf(l.qtySent, l.product!.innerWeightG),
      })),
    };
  }
}
