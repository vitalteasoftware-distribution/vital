import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn, Relation } from 'typeorm';
import { Distributor, RouteEntity, Shop } from '../org/org.entities';
import { User } from '../users/user.entity';
import { Product } from '../products/product.entities';
import { Batch } from '../stock/stock.entities';
import { Scheme } from '../schemes/scheme.entity';
import { paisaTransformer, numericTransformer } from '../../common/money';

/**
 * Field records created on the salesman's phone carry a client-made UUID as their id, so a record
 * sent twice (weak signal, retry) is stored once.
 */

/** One working day of a salesman (SRS 8.1, 8.9). */
@Entity('salesman_days')
@Index(['salesmanUserId', 'dayDate'], { unique: true })
export class SalesmanDay {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'salesman_user_id', foreignKeyConstraintName: 'fk_salesman_days_salesman' }) salesman?: Relation<User>;
  @Index() @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_salesman_days_distributor' }) distributor?: Relation<Distributor>;
  @Column({ name: 'day_date', type: 'date' }) dayDate: string;
  /** open -> closed (settled with the distributor); unsettled = a newer day was started first. */
  @Column({ type: 'varchar', length: 12 }) status: 'open' | 'unsettled' | 'closed';
  @Column({ name: 'opening_remarks', type: 'varchar', nullable: true }) openingRemarks: string | null;
  @Column({ name: 'expected_cash', type: 'bigint', nullable: true, transformer: paisaTransformer }) expectedCash: number | null;
  @Column({ name: 'received_cash', type: 'bigint', nullable: true, transformer: paisaTransformer }) receivedCash: number | null;
  @Column({ name: 'cash_diff', type: 'bigint', nullable: true, transformer: paisaTransformer }) cashDiff: number | null;
  @Column({ name: 'stock_diff', type: 'jsonb', nullable: true }) stockDiff: Array<{ productId: string; expected: number; counted: number; value: number }> | null;
  @Column({ name: 'settle_remarks', type: 'varchar', nullable: true }) settleRemarks: string | null;
  /** The settlement that closed this day (several pending days close together). */
  @Column({ name: 'settled_in_day_id', type: 'uuid', nullable: true }) settledInDayId: string | null;
  @Column({ name: 'settled_by', type: 'uuid', nullable: true }) settledBy: string | null;
  @Column({ name: 'settled_at', type: 'timestamptz', nullable: true }) settledAt: Date | null;
  @CreateDateColumn({ name: 'opened_at', type: 'timestamptz' }) openedAt: Date;
}

/** Stock issued from the distributor warehouse to a salesman's vehicle. */
@Entity('load_sheets')
export class LoadSheet {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'load_no' }) loadNo: string;
  @Index() @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'salesman_user_id', foreignKeyConstraintName: 'fk_load_sheets_salesman' }) salesman?: Relation<User>;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_load_sheets_distributor' }) distributor?: Relation<Distributor>;
  @Column({ name: 'load_date', type: 'date' }) loadDate: string;
  @Column({ type: 'varchar', length: 12 }) status: 'issued' | 'confirmed';
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true }) confirmedAt: Date | null;
}

@Entity('load_lines')
export class LoadLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'load_id', type: 'uuid' }) loadId: string;
  @ManyToOne(() => LoadSheet, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'load_id', foreignKeyConstraintName: 'fk_load_lines_load' }) load?: Relation<LoadSheet>;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_load_lines_product' }) product?: Relation<Product>;
  @Column({ name: 'batch_id', type: 'uuid' }) batchId: string;
  @ManyToOne(() => Batch, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'fk_load_lines_batch' }) batch?: Relation<Batch>;
  @Column({ name: 'qty_inner', type: 'int' }) qtyInner: number;
}

/** A shop bill: van sale (completed at once) or order booking (delivered later). */
@Entity('shop_bills')
@Index(['shopId', 'billAt'])
@Index(['salesmanUserId', 'billAt'])
export class ShopBill {
  @PrimaryColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'bill_no' }) billNo: string;
  @Column({ type: 'varchar', length: 10 }) kind: 'van_sale' | 'booking';
  @Column({ type: 'varchar', length: 16 }) status: 'completed' | 'booked' | 'delivered' | 'part_delivered' | 'refused' | 'cancelled';
  @Column({ name: 'shop_id', type: 'uuid' }) shopId: string;
  @ManyToOne(() => Shop, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'shop_id', foreignKeyConstraintName: 'fk_shop_bills_shop' }) shop?: Relation<Shop>;
  @Index() @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'salesman_user_id', foreignKeyConstraintName: 'fk_shop_bills_salesman' }) salesman?: Relation<User>;
  @Column({ name: 'day_id', type: 'uuid', nullable: true }) dayId: string | null;
  @Column({ name: 'route_id', type: 'uuid', nullable: true }) routeId: string | null;
  @ManyToOne(() => RouteEntity, { onDelete: 'SET NULL' }) @JoinColumn({ name: 'route_id', foreignKeyConstraintName: 'fk_shop_bills_route' }) route?: Relation<RouteEntity>;
  @Column({ name: 'off_route', default: false }) offRoute: boolean;
  @Column({ name: 'bill_at', type: 'timestamptz' }) billAt: Date;
  /** When the shop's balance is charged: at booking or at delivery (distributor setting at the time). */
  @Column({ name: 'invoice_timing', type: 'varchar', length: 10 }) invoiceTiming: 'booking' | 'delivery';
  @Column({ type: 'bigint', transformer: paisaTransformer }) gross: number;
  @Column({ name: 'scheme_discount', type: 'bigint', default: 0, transformer: paisaTransformer }) schemeDiscount: number;
  @Column({ name: 'zm_so_discount', type: 'bigint', default: 0, transformer: paisaTransformer }) zmSoDiscount: number;
  @Column({ name: 'dist_discount', type: 'bigint', default: 0, transformer: paisaTransformer }) distDiscount: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) net: number;
  /** Booking: net of what was actually delivered. */
  @Column({ name: 'delivered_net', type: 'bigint', nullable: true, transformer: paisaTransformer }) deliveredNet: number | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lat: number | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lng: number | null;
  /** Things to review: credit_over, price_mismatch, stock_short, discount_over_cap... */
  @Column({ type: 'text', array: true, default: '{}' }) flags: string[];
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @CreateDateColumn({ name: 'synced_at', type: 'timestamptz' }) syncedAt: Date;
}

@Entity('shop_bill_lines')
export class ShopBillLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'bill_id', type: 'uuid' }) billId: string;
  @ManyToOne(() => ShopBill, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'bill_id', foreignKeyConstraintName: 'fk_shop_bill_lines_bill' }) bill?: Relation<ShopBill>;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_shop_bill_lines_product' }) product?: Relation<Product>;
  @Column({ name: 'qty_outer', type: 'int', default: 0 }) qtyOuter: number;
  @Column({ name: 'qty_inner', type: 'int', default: 0 }) qtyInner: number;
  /** Total in packs/sachets. */
  @Column({ name: 'qty_total', type: 'int' }) qtyTotal: number;
  @Column({ name: 'qty_delivered', type: 'int', nullable: true }) qtyDelivered: number | null;
  @Column({ name: 'price_outer', type: 'bigint', transformer: paisaTransformer }) priceOuter: number;
  @Column({ name: 'price_inner', type: 'bigint', transformer: paisaTransformer }) priceInner: number;
  @Column({ type: 'bigint', transformer: paisaTransformer }) gross: number;
  @Column({ name: 'is_free', default: false }) isFree: boolean;
  @Column({ name: 'scheme_id', type: 'uuid', nullable: true }) schemeId: string | null;
  @ManyToOne(() => Scheme, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'scheme_id', foreignKeyConstraintName: 'fk_shop_bill_lines_scheme' }) scheme?: Relation<Scheme>;
}

/** Each reduction on a bill, kept separately so the right party pays for it (SRS 8.6, 9). */
@Entity('bill_discounts')
@Index(['type', 'status'])
export class BillDiscount {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'bill_id', type: 'uuid' }) billId: string;
  @ManyToOne(() => ShopBill, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'bill_id', foreignKeyConstraintName: 'fk_bill_discounts_bill' }) bill?: Relation<ShopBill>;
  @Column({ type: 'varchar', length: 12 }) type: 'scheme' | 'zm_so' | 'distributor';
  @Column({ name: 'scheme_id', type: 'uuid', nullable: true }) schemeId: string | null;
  /** ZM/SO discount: the SO or ZM named by the salesman. */
  @Index() @Column({ name: 'authorised_by', type: 'uuid', nullable: true }) authorisedBy: string | null;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'authorised_by', foreignKeyConstraintName: 'fk_bill_discounts_authoriser' }) authoriser?: Relation<User>;
  @Column({ type: 'numeric', precision: 6, scale: 2, nullable: true, transformer: numericTransformer }) percent: number | null;
  @Column({ type: 'bigint', transformer: paisaTransformer }) amount: number;
  /** applied (no confirmation needed), pending, confirmed, rejected. */
  @Column({ type: 'varchar', length: 10 }) status: 'applied' | 'pending' | 'confirmed' | 'rejected';
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'decided_by', type: 'uuid', nullable: true }) decidedBy: string | null;
  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true }) decidedAt: Date | null;
  @Column({ type: 'varchar', nullable: true }) reason: string | null;
  /** Set when the discount goes on a month-end ZM/SO claim (SRS 9.4); never claimed twice. */
  @Column({ name: 'claim_id', type: 'uuid', nullable: true }) claimId: string | null;
}

/** Delivery of a booked order: full, partial or refused. */
@Entity('shop_deliveries')
export class ShopDelivery {
  @PrimaryColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'bill_id', type: 'uuid' }) billId: string;
  @ManyToOne(() => ShopBill, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'bill_id', foreignKeyConstraintName: 'fk_shop_deliveries_bill' }) bill?: Relation<ShopBill>;
  @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @Column({ name: 'day_id', type: 'uuid', nullable: true }) dayId: string | null;
  @Column({ name: 'delivered_at', type: 'timestamptz' }) deliveredAt: Date;
  @Column({ type: 'varchar', length: 8 }) outcome: 'full' | 'partial' | 'refused';
  @Column({ type: 'varchar', nullable: true }) reason: string | null;
  @Column({ name: 'delivered_net', type: 'bigint', transformer: paisaTransformer }) deliveredNet: number;
  /** Invoice-at-booking: value taken back off the shop's balance for what was not delivered. */
  @Column({ name: 'credit_note', type: 'bigint', default: 0, transformer: paisaTransformer }) creditNote: number;
}

/** Money received from a shop (cash by default). */
@Entity('shop_receipts')
@Index(['salesmanUserId', 'receivedAt'])
export class ShopReceipt {
  @PrimaryColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'receipt_no' }) receiptNo: string;
  @Index() @Column({ name: 'shop_id', type: 'uuid' }) shopId: string;
  @ManyToOne(() => Shop, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'shop_id', foreignKeyConstraintName: 'fk_shop_receipts_shop' }) shop?: Relation<Shop>;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @Column({ name: 'day_id', type: 'uuid', nullable: true }) dayId: string | null;
  @Column({ name: 'bill_id', type: 'uuid', nullable: true }) billId: string | null;
  @Column({ type: 'bigint', transformer: paisaTransformer }) amount: number;
  @Column({ type: 'varchar', length: 12, default: 'cash' }) method: 'cash' | 'jazzcash' | 'easypaisa' | 'bank';
  @Column({ type: 'varchar', nullable: true }) reference: string | null;
  @Column({ name: 'received_at', type: 'timestamptz' }) receivedAt: Date;
}

/** Damaged/expired stock taken back from a shop (SRS 8.8). */
@Entity('shop_returns')
export class ShopReturn {
  @PrimaryColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'return_no' }) returnNo: string;
  @Index() @Column({ name: 'shop_id', type: 'uuid' }) shopId: string;
  @ManyToOne(() => Shop, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'shop_id', foreignKeyConstraintName: 'fk_shop_returns_shop' }) shop?: Relation<Shop>;
  @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @Column({ name: 'day_id', type: 'uuid', nullable: true }) dayId: string | null;
  @Column({ type: 'varchar', length: 8 }) settlement: 'credit' | 'replace';
  @Column({ type: 'bigint', transformer: paisaTransformer }) amount: number;
  @Column({ type: 'jsonb' }) lines: Array<{ productId: string; qtyInner: number; reason: 'damaged' | 'expired' }>;
  @Column({ name: 'returned_at', type: 'timestamptz' }) returnedAt: Date;
}

/** Shop visit with GPS and outcome (SRS 8.2). */
@Entity('visits')
@Index(['salesmanUserId', 'visitedAt'])
export class Visit {
  @PrimaryColumn('uuid') id: string;
  @Column({ name: 'day_id', type: 'uuid', nullable: true }) dayId: string | null;
  @Index() @Column({ name: 'shop_id', type: 'uuid' }) shopId: string;
  @ManyToOne(() => Shop, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'shop_id', foreignKeyConstraintName: 'fk_visits_shop' }) shop?: Relation<Shop>;
  @Column({ name: 'salesman_user_id', type: 'uuid' }) salesmanUserId: string;
  @Column({ name: 'visited_at', type: 'timestamptz' }) visitedAt: Date;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lat: number | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lng: number | null;
  @Column({ type: 'varchar', length: 12 }) outcome: 'sale' | 'booking' | 'delivery' | 'recovery' | 'return' | 'no_sale';
  @Column({ type: 'varchar', nullable: true }) reason: string | null;
  @Column({ name: 'off_route', default: false }) offRoute: boolean;
}

/** Every record pushed from a phone, by its client id: makes re-sending safe and keeps errors visible. */
@Entity('sync_events')
export class SyncEvent {
  @PrimaryColumn('uuid') id: string;
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ name: 'device_id', type: 'varchar', nullable: true }) deviceId: string | null;
  @Column({ type: 'varchar', length: 16 }) type: string;
  @Column({ type: 'varchar', length: 8 }) status: 'ok' | 'error';
  @Column({ type: 'varchar', nullable: true }) error: string | null;
  @Column({ type: 'jsonb' }) payload: Record<string, unknown>;
  @CreateDateColumn({ name: 'received_at', type: 'timestamptz' }) receivedAt: Date;
}

/** ZM switches ZM/SO discount confirmation off for the zone or for one SO (default ON). */
@Entity('discount_rules')
@Index(['zoneId', 'soUserId'], { unique: true })
export class DiscountRule {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'zone_id', type: 'uuid' }) zoneId: string;
  /** Null = the whole zone. */
  @Column({ name: 'so_user_id', type: 'uuid', nullable: true }) soUserId: string | null;
  @Column({ name: 'confirmation_required' }) confirmationRequired: boolean;
  @Column({ name: 'updated_by', type: 'uuid' }) updatedBy: string;
  @CreateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
