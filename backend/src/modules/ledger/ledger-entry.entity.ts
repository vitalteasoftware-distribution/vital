import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { paisaTransformer } from '../../common/money';

/** salesman: cash and stock shortages found at day closing. */
export type LedgerAccountType = 'distributor' | 'shop' | 'salesman';

/**
 * Every money movement is one row. Balance = sum(debit) - sum(credit).
 * Positive balance = the account owes; negative = advance. Rows are never edited or deleted;
 * a mistake is corrected by a reversing row (reversal_of).
 */
@Entity('ledger_entries')
@Check('ck_ledger_amounts', 'debit >= 0 AND credit >= 0')
@Index(['accountType', 'accountId', 'entryDate'])
@Index('uq_ledger_opening', ['accountType', 'accountId'], { unique: true, where: `doc_type = 'opening'` })
export class LedgerEntry {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' }) id: string;
  @Column({ name: 'account_type', type: 'varchar', length: 12 }) accountType: LedgerAccountType;
  @Column({ name: 'account_id', type: 'uuid' }) accountId: string;
  @Column({ name: 'entry_date', type: 'date' }) entryDate: string;
  @Column({ name: 'doc_type', type: 'varchar', length: 20 }) docType: string;
  @Column({ name: 'doc_id', type: 'uuid', nullable: true }) docId: string | null;
  @Column({ name: 'doc_no', type: 'varchar', nullable: true }) docNo: string | null;
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) debit: number;
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) credit: number;
  @Column({ type: 'varchar', nullable: true }) narration: string | null;
  @Column({ name: 'reversal_of', type: 'bigint', nullable: true }) reversalOf: string | null;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
