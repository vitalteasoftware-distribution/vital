import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Payment, PaymentMethod, PaymentStatus } from './payment.entity';
import { Distributor } from '../org/org.entities';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { FilesService } from '../files/files.service';
import { ScopeService } from '../org/scope.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../../common/app-error';
import { AuthUser, hasPermission } from '../../common/auth-user';
import { nextDocNo } from '../numbering/numbering';
import { PageQuery, pageOf } from '../../common/pagination';
import { toPaisa, toRupees } from '../../common/money';
import { today } from '../../common/qty';

const METHODS: PaymentMethod[] = ['bank', 'cash', 'online', 'jazzcash', 'easypaisa', 'cheque'];
const NEEDS_REFERENCE: PaymentMethod[] = ['online', 'jazzcash', 'easypaisa', 'cheque'];
const NEEDS_PROOF: PaymentMethod[] = ['bank', 'online', 'jazzcash', 'easypaisa', 'cheque'];

export class CreatePaymentDto {
  @IsUUID() distributorId: string;
  @IsIn(METHODS) method: PaymentMethod;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) amount: number;
  @IsOptional() @IsDateString() paymentDate?: string;
  @IsOptional() @IsString() @MaxLength(80) bankName?: string;
  @IsOptional() @IsString() @MaxLength(60) reference?: string;
  @IsOptional() @IsDateString() chequeDate?: string;
  @IsOptional() @IsUUID() proofFileId?: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
export class PaymentQuery extends PageQuery {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsIn(METHODS) method?: string;
  @IsOptional() @IsUUID() distributorId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(['true']) duplicatesOnly?: string;
  /** Cheques not yet cleared whose cheque date is within this many days (post-dated and due). */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(365) chequesDueInDays?: number;
}
export class NoteDto {
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}

/** Allowed status changes (SRS 6.5). */
const FLOW: Record<string, PaymentStatus[]> = {
  verify: ['submitted'],
  reject: ['submitted', 'received', 'deposited'],
  deposit: ['received'],
  clear: ['received', 'deposited'],
  bounce: ['deposited', 'cleared'],
};

@Injectable()
export class PaymentsService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(Payment) private readonly repo: Repository<Payment>,
    private readonly files: FilesService,
    private readonly scope: ScopeService,
    private readonly audit: AuditService,
  ) {}

  private view(p: Payment) {
    const { distributor, proofFile, ...rest } = p;
    void proofFile;
    return {
      ...rest,
      amount: toRupees(p.amount),
      distributor: distributor ? { id: distributor.id, code: distributor.code, businessName: distributor.businessName, businessNameUr: distributor.businessNameUr } : undefined,
    };
  }

  async create(dto: CreatePaymentDto, user: AuthUser) {
    await this.scope.assertDistributor(user, dto.distributorId);
    const reference = dto.reference?.trim() || null;
    if (NEEDS_REFERENCE.includes(dto.method) && !reference) throw AppError.hierarchy('Transaction ID / cheque number is required.');
    if (dto.method === 'cheque' && !dto.chequeDate) throw AppError.hierarchy('Cheque date is required.');
    const office = hasPermission(user, 'payments.verify');
    if (NEEDS_PROOF.includes(dto.method) && !dto.proofFileId && !office) throw new AppError('PROOF_REQUIRED', 422);
    if (dto.proofFileId) await this.files.assertUsable(dto.proofFileId, user);
    const amount = toPaisa(dto.amount);
    const paymentDate = dto.paymentDate ?? today();
    const id = await this.ds.transaction(async (m) => {
      // Possible duplicate: same reference for the same method, or same distributor + bank + date + amount.
      const dup = await m.query(
        `SELECT id FROM payments WHERE status NOT IN ('rejected','bounced') AND (
           ($1::text IS NOT NULL AND method = $2 AND lower(reference) = lower($1)) OR
           (distributor_id = $3 AND method = $2 AND payment_date = $4 AND amount = $5 AND coalesce(bank_name,'') = coalesce($6,'')))
         ORDER BY created_at LIMIT 1`,
        [reference, dto.method, dto.distributorId, paymentDate, amount, dto.bankName ?? null],
      );
      const status: PaymentStatus = dto.method === 'cheque' ? 'received' : 'submitted';
      const p = await m.getRepository(Payment).save(
        m.getRepository(Payment).create({
          paymentNo: await nextDocNo(m, 'PAY'),
          distributorId: dto.distributorId,
          method: dto.method,
          amount,
          paymentDate,
          bankName: dto.bankName ?? null,
          reference,
          chequeDate: dto.chequeDate ?? null,
          proofFileId: dto.proofFileId ?? null,
          status,
          possibleDuplicateOf: dup[0]?.id ?? null,
          note: dto.note ?? null,
          createdBy: user.id,
          statusHistory: [{ status, at: new Date().toISOString(), by: user.id }],
        }),
      );
      await this.audit.log({ actor: user, action: 'create', entity: 'payment', entityId: p.id, after: p }, m);
      // Cash received at the office by accounts is verified on entry.
      if (dto.method === 'cash' && office && !p.possibleDuplicateOf) await this.credit(m, p, user, 'verified');
      return p.id;
    });
    return this.get(id, user);
  }

  private async credit(m: EntityManager, p: Payment, user: AuthUser, status: PaymentStatus, note?: string) {
    await m.getRepository(LedgerEntry).insert({
      accountType: 'distributor', accountId: p.distributorId, entryDate: p.method === 'cheque' ? today() : p.paymentDate,
      docType: 'payment', docId: p.id, docNo: p.paymentNo, debit: 0, credit: p.amount,
      narration: `Payment ${p.method}${p.reference ? ` ${p.reference}` : ''}`, createdBy: user.id,
    });
    await this.setStatus(m, p, status, user, note, true);
  }

  private async setStatus(m: EntityManager, p: Payment, status: PaymentStatus, user: AuthUser, note?: string, verified = false) {
    const history = [...p.statusHistory, { status, at: new Date().toISOString(), by: user.id, ...(note ? { note } : {}) }];
    await m.getRepository(Payment).update(p.id, {
      status,
      statusHistory: history,
      ...(verified ? { verifiedBy: user.id, verifiedAt: new Date() } : {}),
      ...(status === 'rejected' ? { rejectReason: note ?? null } : {}),
    });
    await this.audit.log({ actor: user, action: status, entity: 'payment', entityId: p.id, before: { status: p.status }, after: { status, note } }, m);
  }

  async act(id: string, action: keyof typeof FLOW, note: string | undefined, user: AuthUser) {
    await this.ds.transaction(async (m) => {
      const p = await m.getRepository(Payment).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!p) throw AppError.notFound('payment');
      await this.scope.assertDistributor(user, p.distributorId);
      const chequeOnly = ['deposit', 'clear', 'bounce'].includes(action);
      if ((chequeOnly && p.method !== 'cheque') || (action === 'verify' && p.method === 'cheque') || !FLOW[action].includes(p.status))
        throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'payment', status: p.status });
      if ((action === 'reject' || action === 'bounce') && !note?.trim()) throw new AppError('REASON_REQUIRED', 422);
      switch (action) {
        case 'verify':
          return this.credit(m, p, user, 'verified', note);
        case 'clear':
          return this.credit(m, p, user, 'cleared', note);
        case 'deposit':
          return this.setStatus(m, p, 'deposited', user, note);
        case 'reject':
          return this.setStatus(m, p, 'rejected', user, note);
        case 'bounce': {
          if (p.status === 'cleared') {
            // Reverse the credit that was given when the cheque cleared.
            const original = await m.getRepository(LedgerEntry).findOneByOrFail({ docType: 'payment', docId: p.id });
            await m.getRepository(LedgerEntry).insert({
              accountType: 'distributor', accountId: p.distributorId, entryDate: today(), docType: 'cheque_bounce', docId: p.id, docNo: p.paymentNo,
              debit: p.amount, credit: 0, narration: `Cheque bounced: ${p.reference} (${note})`, reversalOf: original.id, createdBy: user.id,
            });
          }
          return this.setStatus(m, p, 'bounced', user, note);
        }
      }
    });
    return this.get(id, user);
  }

  async list(q: PaymentQuery, user: AuthUser) {
    const qb = this.repo.createQueryBuilder('p').leftJoinAndSelect('p.distributor', 'd').orderBy('p.createdAt', 'DESC');
    this.scope.applyToDistributors(qb, user, 'd');
    if (q.status) qb.andWhere('p.status = ANY(:st)', { st: q.status.split(',') });
    if (q.method) qb.andWhere('p.method = :m', { m: q.method });
    if (q.distributorId) qb.andWhere('p.distributor_id = :dist', { dist: q.distributorId });
    if (q.from) qb.andWhere('p.payment_date >= :from', { from: q.from });
    if (q.to) qb.andWhere('p.payment_date <= :to', { to: q.to });
    if (q.duplicatesOnly) qb.andWhere('p.possible_duplicate_of IS NOT NULL');
    if (q.chequesDueInDays !== undefined)
      qb.andWhere(`p.method = 'cheque' AND p.status IN ('received','deposited') AND p.cheque_date <= (CURRENT_DATE + CAST(:days AS int))`, { days: q.chequesDueInDays }).orderBy('p.chequeDate', 'ASC');
    if (q.q) qb.andWhere('(p.payment_no ILIKE :q OR p.reference ILIKE :q OR d.code ILIKE :q OR d.business_name ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    return pageOf(items.map((p) => this.view(p)), total, q);
  }

  async get(id: string, user: AuthUser) {
    const p = await this.repo.findOne({ where: { id }, relations: { distributor: true } });
    if (!p) throw AppError.notFound('payment');
    await this.scope.assertDistributor(user, p.distributorId);
    const dup = p.possibleDuplicateOf ? await this.repo.findOneBy({ id: p.possibleDuplicateOf }) : null;
    const bounces = await this.repo.count({ where: { distributorId: p.distributorId, status: 'bounced' } });
    return {
      ...this.view(p),
      duplicate: dup ? { id: dup.id, paymentNo: dup.paymentNo, status: dup.status, amount: toRupees(dup.amount), paymentDate: dup.paymentDate } : null,
      distributorBounceCount: bounces,
    };
  }
}
