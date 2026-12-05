import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { numericTransformer, paisaTransformer } from '../../common/money';

/** One SKU. Cartons hold packs, bags hold sachets: same outer/inner structure. */
@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() code: string;
  @Column({ name: 'name_en' }) nameEn: string;
  @Column({ name: 'name_ur', type: 'varchar', nullable: true }) nameUr: string | null;
  @Column({ name: 'outer_unit', type: 'varchar', length: 10 }) outerUnit: 'carton' | 'bag';
  @Column({ name: 'inner_unit', type: 'varchar', length: 10 }) innerUnit: 'pack' | 'sachet' | 'bundle';
  @Column({ name: 'inner_per_outer', type: 'int' }) innerPerOuter: number;
  @Column({ name: 'inner_weight_g', type: 'numeric', precision: 10, scale: 3, transformer: numericTransformer }) innerWeightG: number;
  @Column({ type: 'varchar', nullable: true }) barcode: string | null;
  @Column({ name: 'sort_order', type: 'int', default: 0 }) sortOrder: number;
  /** Photo shown on the salesman's product grid (a stored file; readable by every signed-in user). */
  @Column({ name: 'image_file_id', type: 'uuid', nullable: true }) imageFileId: string | null;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/**
 * Price history: one row per product per effective date. The price on a date is the row with
 * the latest effective_from <= that date. Old bills keep the price that applied when made.
 */
@Entity('product_prices')
@Index(['productId', 'effectiveFrom'], { unique: true })
export class ProductPrice {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_product_prices_product_id' }) product?: Relation<Product>;
  @Column({ name: 'effective_from', type: 'date' }) effectiveFrom: string;
  /** Company -> distributor, per outer unit (paisa). */
  @Column({ name: 'distributor_price', type: 'bigint', transformer: paisaTransformer }) distributorPrice: number;
  /** Distributor -> shop, per outer unit (paisa). Fixed by the company. */
  @Column({ name: 'shop_price_outer', type: 'bigint', transformer: paisaTransformer }) shopPriceOuter: number;
  /** Distributor -> shop, per inner unit (paisa). */
  @Column({ name: 'shop_price_inner', type: 'bigint', transformer: paisaTransformer }) shopPriceInner: number;
  @Column({ name: 'mrp_inner', type: 'bigint', nullable: true, transformer: paisaTransformer }) mrpInner: number | null;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
