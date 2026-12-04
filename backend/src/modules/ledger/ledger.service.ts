import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { LedgerAccountType, LedgerEntry } from './ledger-entry.entity';
import { AppError } from '../../common/app-error';
import { toRupees } from '../../common/money';
import { AuthUser } from '../../common/auth-user';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class LedgerService {
  constructor(
    @InjectRepository(LedgerEntry) private readonly repo: Repository<LedgerEntry>,
    private readonly audit: AuditService,
  ) {}

  /**
   * Opening balance as of a cut-off date. Positive = account owes; negative = advance.
   * Only one opening entry per account (enforced by a unique index too).
   */
  async postOpening(
    accountType: LedgerAccountType,
    accountId: string,
    amountPaisa: number,
    asOf: string,
    actor: AuthUser,
    manager?: EntityManager,
  ) {
    const run = async (m: EntityManager) => {
      const repo = m.getRepository(LedgerEntry);
      if (await repo.exists({ where: { accountType, accountId, docType: 'opening' } })) throw new AppError('OPENING_EXISTS', 409);
      const entry = await repo.save(
        repo.create({
          accountType,
          accountId,
          entryDate: asOf,
          docType: 'opening',
          debit: amountPaisa > 0 ? amountPaisa : 0,
          credit: amountPaisa < 0 ? -amountPaisa : 0,
          narration: 'Opening balance',
          createdBy: actor.id,
        }),
      );
      await this.audit.log({ actor, action: 'create', entity: 'ledger_entry', entityId: entry.id, after: entry }, m);
      return entry;
    };
    return manager ? run(manager) : this.repo.manager.transaction(run);
  }

  async balancePaisa(accountType: LedgerAccountType, accountId: string, upTo?: string): Promise<number> {
    const qb = this.repo
      .createQueryBuilder('e')
      .select('COALESCE(SUM(e.debit - e.credit), 0)', 'bal')
      .where('e.account_type = :t AND e.account_id = :id', { t: accountType, id: accountId });
    if (upTo) qb.andWhere('e.entry_date <= :upTo', { upTo });
    const { bal } = (await qb.getRawOne()) as { bal: string };
    return Number(bal);
  }

  /** Statement with running balance (in rupees). */
  async statement(accountType: LedgerAccountType, accountId: string, from?: string, to?: string) {
    const opening = from ? await this.balancePaisa(accountType, accountId, this.dayBefore(from)) : 0;
    const qb = this.repo
      .createQueryBuilder('e')
      .where('e.account_type = :t AND e.account_id = :id', { t: accountType, id: accountId })
      .orderBy('e.entry_date', 'ASC')
      .addOrderBy('e.id', 'ASC');
    if (from) qb.andWhere('e.entry_date >= :from', { from });
    if (to) qb.andWhere('e.entry_date <= :to', { to });
    const rows = await qb.getMany();
    let running = opening;
    const lines = rows.map((e) => {
      running += e.debit - e.credit;
      return {
        id: e.id,
        date: e.entryDate,
        docType: e.docType,
        docNo: e.docNo,
        narration: e.narration,
        debit: toRupees(e.debit),
        credit: toRupees(e.credit),
        balance: toRupees(running),
      };
    });
    return { openingBalance: toRupees(opening), lines, closingBalance: toRupees(running) };
  }

  private dayBefore(d: string) {
    const dt = new Date(`${d}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  }
}
