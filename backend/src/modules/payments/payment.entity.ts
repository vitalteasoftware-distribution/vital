import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { Distributor } from '../org/org.entities';
import { StoredFile } from '../files/stored-file.entity';
import { paisaTransformer } from '../../common/money';

export type PaymentMethod = 'bank' | 'cash' | 'online' | 'jazzcash' | 'easypaisa' | 'cheque';
/** Non-cheque: submitted -> verified | rejected. Cheque: received -> deposited -> cleared | bounced (rejected if invalid). */
export type PaymentStatus = 'submitted' | 'verified' | 'rejected' | 'received' | 'deposited' | 'cleared' | 'bounced';

@Entity('payments')
@Index(['distributorId', 'status'])
export class Payment {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'payment_no' }) paymentNo: string;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_payments_distributor_id' }) distributor?: Relation<Distributor>;
  @Column({ type: 'varchar', length: 12 }) method: PaymentMethod;
  @Column({ type: 'bigint', transformer: paisaTransformer }) amount: number;
  @Column({ name: 'payment_date', type: 'date' }) paymentDate: string;
  @Column({ name: 'bank_name', type: 'varchar', nullable: true }) bankName: string | null;
  /** Transaction id, deposit slip number or cheque number. */
  @Index() @Column({ type: 'varchar', nullable: true }) reference: string | null;
  @Column({ name: 'cheque_date', type: 'date', nullable: true }) chequeDate: string | null;
  @Column({ name: 'proof_file_id', type: 'uuid', nullable: true }) proofFileId: string | null;
  @ManyToOne(() => StoredFile, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'proof_file_id', foreignKeyConstraintName: 'fk_payments_proof_file_id' }) proofFile?: Relation<StoredFile>;
  @Column({ type: 'varchar', length: 12 }) status: PaymentStatus;
  @Column({ name: 'possible_duplicate_of', type: 'uuid', nullable: true }) possibleDuplicateOf: string | null;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'reject_reason', type: 'varchar', nullable: true }) rejectReason: string | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @Column({ name: 'verified_by', type: 'uuid', nullable: true }) verifiedBy: string | null;
  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true }) verifiedAt: Date | null;
  @Column({ name: 'status_history', type: 'jsonb', default: '[]' }) statusHistory: Array<{ status: string; at: string; by: string; note?: string }>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
