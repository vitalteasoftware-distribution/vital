import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { Depot, Distributor } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { Batch } from '../stock/stock.entities';
import { paisaTransformer } from '../../common/money';

export type ClaimType = 'return' | 'dispatch_shortage' | 'scheme' | 'zm_so_discount';
/** submitted -> verified (SO) -> [stock received at depot, returns only] -> approved / part_approved / rejected -> credited */
export type ClaimStatus = 'submitted' | 'verified' | 'received' | 'approved' | 'part_approved' | 'rejected' | 'credited';

@Entity('claims')
@Index(['distributorId', 'status'])
export class Claim {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'claim_no' }) claimNo: string;
  @Column({ type: 'varchar', length: 20 }) type: ClaimType;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_claims_distributor_id' }) distributor?: Relation<Distributor>;
  /** Depot that receives returned stock. */
  @Column({ name: 'depot_id', type: 'uuid', nullable: true }) depotId: string | null;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'depot_id', foreignKeyConstraintName: 'fk_claims_depot_id' }) depot?: Relation<Depot>;
  @Column({ type: 'varchar', length: 16 }) status: ClaimStatus;
  @Column({ name: 'claim_date', type: 'date' }) claimDate: string;
  @Column({ name: 'claimed_amount', type: 'bigint', transformer: paisaTransformer }) claimedAmount: number;
  @Column({ name: 'approved_amount', type: 'bigint', default: 0, transformer: paisaTransformer }) approvedAmount: number;
  /** e.g. the dispatch that arrived short. */
  @Column({ name: 'ref_type', type: 'varchar', nullable: true }) refType: string | null;
  @Column({ name: 'ref_id', type: 'uuid', nullable: true }) refId: string | null;
  @Column({ name: 'photo_file_ids', type: 'uuid', array: true, default: '{}' }) photoFileIds: string[];
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'status_history', type: 'jsonb', default: '[]' }) statusHistory: Array<{ status: string; at: string; by: string; note?: string }>;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('claim_lines')
export class ClaimLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'claim_id', type: 'uuid' }) claimId: string;
  @ManyToOne(() => Claim, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'claim_id', foreignKeyConstraintName: 'fk_claim_lines_claim_id' }) claim?: Relation<Claim>;
  @Column({ name: 'product_id', type: 'uuid', nullable: true }) productId: string | null;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_claim_lines_product_id' }) product?: Relation<Product>;
  @Column({ name: 'batch_id', type: 'uuid', nullable: true }) batchId: string | null;
  @ManyToOne(() => Batch, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'fk_claim_lines_batch_id' }) batch?: Relation<Batch>;
  /** Inner units (packs/sachets). */
  @Column({ name: 'qty_inner', type: 'int', default: 0 }) qtyInner: number;
  @Column({ name: 'qty_received', type: 'int', nullable: true }) qtyReceived: number | null;
  @Column({ type: 'varchar', length: 20, nullable: true }) reason: 'damaged' | 'expired' | 'shortage' | string | null;
  @Column({ type: 'varchar', nullable: true }) description: string | null;
  @Column({ type: 'bigint', transformer: paisaTransformer }) amount: number;
  @Column({ name: 'approved_amount', type: 'bigint', nullable: true, transformer: paisaTransformer }) approvedAmount: number | null;
  @Column({ name: 'reject_reason', type: 'varchar', nullable: true }) rejectReason: string | null;
}
