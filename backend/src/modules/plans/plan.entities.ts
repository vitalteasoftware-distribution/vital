import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { Distributor } from '../org/org.entities';
import { PrimaryOrder } from '../orders/order.entities';
import { paisaTransformer } from '../../common/money';

/**
 * Morning Deposit Plan (SRS 7.1): one line per distributor per day. Entered by the SO, the
 * distributor, or the office. Status (planned/deposited/verified/short/missed) is worked out from
 * the distributor's actual payments of that day, so nobody has to update it by hand.
 */
@Entity('deposit_plan_lines')
@Index(['planDate', 'distributorId'], { unique: true })
export class DepositPlanLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'plan_date', type: 'date' }) planDate: string;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_deposit_plan_lines_distributor_id' }) distributor?: Relation<Distributor>;
  /** SO responsible at the time (for reports even if the distributor later moves). */
  @Index() @Column({ name: 'so_user_id', type: 'uuid', nullable: true }) soUserId: string | null;
  @Column({ name: 'planned_amount', type: 'bigint', transformer: paisaTransformer }) plannedAmount: number;
  @Column({ type: 'varchar', length: 12, nullable: true }) method: string | null;
  /** Order demand: [{ productId, qtyOuter }]. */
  @Column({ type: 'jsonb', default: '[]' }) demand: Array<{ productId: string; qtyOuter: number }>;
  @Column({ name: 'order_id', type: 'uuid', nullable: true }) orderId: string | null;
  @ManyToOne(() => PrimaryOrder, { onDelete: 'SET NULL' }) @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'fk_deposit_plan_lines_order_id' }) order?: Relation<PrimaryOrder>;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  /** Required from the SO when nothing was deposited. */
  @Column({ name: 'missed_reason', type: 'varchar', nullable: true }) missedReason: string | null;
  @Column({ name: 'entered_by', type: 'uuid' }) enteredBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
