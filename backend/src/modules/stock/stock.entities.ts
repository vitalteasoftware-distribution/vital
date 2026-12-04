import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation } from 'typeorm';
import { Product } from '../products/product.entities';

/**
 * Where stock can be. Depot (incl. central) and distributor each have a main store and a returns store
 * (damaged/expired stock is never mixed with saleable stock). 'transit' holds stock on the road;
 * 'loss' receives shortages that were written off.
 */
export type LocationKind = 'depot' | 'depot_returns' | 'distributor' | 'distributor_returns' | 'vehicle' | 'vehicle_returns' | 'transit' | 'loss' | 'production' | 'market';

@Entity('stock_locations')
@Index('uq_stock_location', ['kind', 'ownerId'], { unique: true })
export class StockLocation {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 24 }) kind: LocationKind;
  /** depot id, distributor id or salesman user id; null for transit/loss/production. */
  @Column({ name: 'owner_id', type: 'uuid', nullable: true }) ownerId: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('batches')
@Index(['productId', 'batchNo'], { unique: true })
export class Batch {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_batches_product_id' }) product?: Relation<Product>;
  @Column({ name: 'batch_no' }) batchNo: string;
  @Column({ name: 'mfg_date', type: 'date', nullable: true }) mfgDate: string | null;
  @Column({ name: 'expiry_date', type: 'date' }) expiryDate: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

/**
 * The stock ledger. Every change is a pair of rows (minus at the source, plus at the destination)
 * sharing one doc reference. Quantity is in INNER units (packs/sachets). Stock on hand = SUM(qty).
 */
@Entity('stock_movements')
@Index(['locationId', 'productId', 'batchId'])
@Index(['docType', 'docId'])
export class StockMovement {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' }) id: string;
  @Column({ name: 'location_id', type: 'uuid' }) locationId: string;
  @ManyToOne(() => StockLocation, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'location_id', foreignKeyConstraintName: 'fk_stock_movements_location_id' }) location?: Relation<StockLocation>;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_stock_movements_product_id' }) product?: Relation<Product>;
  @Column({ name: 'batch_id', type: 'uuid' }) batchId: string;
  @ManyToOne(() => Batch, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'fk_stock_movements_batch_id' }) batch?: Relation<Batch>;
  @Column({ type: 'int' }) qty: number;
  @Column({ name: 'doc_type', type: 'varchar', length: 24 }) docType: string;
  @Column({ name: 'doc_id', type: 'uuid' }) docId: string;
  @Column({ name: 'doc_no', type: 'varchar', nullable: true }) docNo: string | null;
  @Column({ type: 'varchar', nullable: true }) reason: string | null;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;
  @Index() @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

/** Stock-in from production and stock adjustments. */
@Entity('stock_docs')
export class StockDoc {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'doc_no' }) docNo: string;
  @Column({ type: 'varchar', length: 20 }) type: 'production_in' | 'adjustment' | 'distributor_count';
  @Column({ name: 'depot_id', type: 'uuid', nullable: true }) depotId: string | null;
  @Column({ name: 'distributor_id', type: 'uuid', nullable: true }) distributorId: string | null;
  @Column({ name: 'doc_date', type: 'date' }) docDate: string;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
