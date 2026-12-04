import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { Depot, Distributor } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { Batch } from '../stock/stock.entities';
import { Scheme } from '../schemes/scheme.entity';
import { paisaTransformer } from '../../common/money';

export type OrderStatus = 'draft' | 'submitted' | 'ready' | 'part_dispatched' | 'dispatched' | 'cancelled';

export interface CreditCheck {
  mode: 'off' | 'warning' | 'block';
  limit: number; // paisa
  exposure: number; // balance + open orders + this order, paisa
  over: number; // paisa over the limit (0 if within)
}

@Entity('primary_orders')
@Index(['distributorId', 'status'])
export class PrimaryOrder {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'order_no' }) orderNo: string;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_primary_orders_distributor_id' }) distributor?: Relation<Distributor>;
  @Column({ name: 'depot_id', type: 'uuid' }) depotId: string;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'depot_id', foreignKeyConstraintName: 'fk_primary_orders_depot_id' }) depot?: Relation<Depot>;
  @Column({ type: 'varchar', length: 16 }) status: OrderStatus;
  @Column({ name: 'order_date', type: 'date' }) orderDate: string;
  @Column({ type: 'varchar', length: 12, default: 'office' }) source: 'office' | 'so' | 'distributor';
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) gross: number;
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) discount: number;
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) net: number;
  /** Net value already dispatched (for open-order exposure). */
  @Column({ name: 'dispatched_net', type: 'bigint', default: 0, transformer: paisaTransformer }) dispatchedNet: number;
  @Column({ name: 'credit_check', type: 'jsonb', nullable: true }) creditCheck: CreditCheck | null;
  @Column({ name: 'schemes_applied', type: 'jsonb', default: '[]' }) schemesApplied: Array<{ schemeId: string; code: string; benefit: number }>;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'cancel_reason', type: 'varchar', nullable: true }) cancelReason: string | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true }) submittedAt: Date | null;
  @Column({ name: 'approved_by', type: 'uuid', nullable: true }) approvedBy: string | null;
  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true }) approvedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('primary_order_lines')
export class PrimaryOrderLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @ManyToOne(() => PrimaryOrder, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'fk_primary_order_lines_order_id' }) order?: Relation<PrimaryOrder>;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_primary_order_lines_product_id' }) product?: Relation<Product>;
  /** Cartons / bags. */
  @Column({ name: 'qty_outer', type: 'int' }) qtyOuter: number;
  @Column({ name: 'qty_dispatched', type: 'int', default: 0 }) qtyDispatched: number;
  /** Distributor price per outer on the order date (paisa). 0 for free lines. */
  @Column({ name: 'unit_price', type: 'bigint', transformer: paisaTransformer }) unitPrice: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) gross: number;
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) discount: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) net: number;
  @Column({ name: 'is_free', default: false }) isFree: boolean;
  @Column({ name: 'scheme_id', type: 'uuid', nullable: true }) schemeId: string | null;
  @ManyToOne(() => Scheme, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'scheme_id', foreignKeyConstraintName: 'fk_primary_order_lines_scheme_id' }) scheme?: Relation<Scheme>;
  @Column({ name: 'line_no', type: 'int' }) lineNo: number;
}

export type DispatchStatus = 'dispatched' | 'received' | 'received_short';

@Entity('dispatches')
export class Dispatch {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'invoice_no' }) invoiceNo: string;
  @Index({ unique: true }) @Column({ name: 'gate_pass_no' }) gatePassNo: string;
  @Index() @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @ManyToOne(() => PrimaryOrder, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'fk_dispatches_order_id' }) order?: Relation<PrimaryOrder>;
  @Index() @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_dispatches_distributor_id' }) distributor?: Relation<Distributor>;
  @Column({ name: 'depot_id', type: 'uuid' }) depotId: string;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'depot_id', foreignKeyConstraintName: 'fk_dispatches_depot_id' }) depot?: Relation<Depot>;
  @Column({ type: 'varchar', length: 16 }) status: DispatchStatus;
  @Column({ name: 'dispatch_date', type: 'date' }) dispatchDate: string;
  @Column({ name: 'vehicle_no', type: 'varchar', nullable: true }) vehicleNo: string | null;
  @Column({ name: 'driver_name', type: 'varchar', nullable: true }) driverName: string | null;
  @Column({ type: 'bigint', transformer: paisaTransformer }) gross: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) discount: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) net: number;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'received_by', type: 'uuid', nullable: true }) receivedBy: string | null;
  @Column({ name: 'received_at', type: 'timestamptz', nullable: true }) receivedAt: Date | null;
}

@Entity('dispatch_lines')
export class DispatchLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'dispatch_id', type: 'uuid' }) dispatchId: string;
  @ManyToOne(() => Dispatch, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'dispatch_id', foreignKeyConstraintName: 'fk_dispatch_lines_dispatch_id' }) dispatch?: Relation<Dispatch>;
  @Column({ name: 'order_line_id', type: 'uuid' }) orderLineId: string;
  @ManyToOne(() => PrimaryOrderLine, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'order_line_id', foreignKeyConstraintName: 'fk_dispatch_lines_order_line_id' }) orderLine?: Relation<PrimaryOrderLine>;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_dispatch_lines_product_id' }) product?: Relation<Product>;
  @Column({ name: 'batch_id', type: 'uuid' }) batchId: string;
  @ManyToOne(() => Batch, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'fk_dispatch_lines_batch_id' }) batch?: Relation<Batch>;
  @Column({ name: 'qty_outer', type: 'int' }) qtyOuter: number;
  @Column({ name: 'qty_received', type: 'int', nullable: true }) qtyReceived: number | null;
  /** Net value per outer after discounts (paisa, may have fractions -> stored as numeric paisa*1). */
  @Column({ type: 'bigint', transformer: paisaTransformer }) gross: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) discount: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) net: number;
  @Column({ name: 'is_free', default: false }) isFree: boolean;
}
