import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { User } from '../users/user.entity';
import { numericTransformer, paisaTransformer } from '../../common/money';

export type CreditMode = 'off' | 'warning' | 'block';

@Entity('zones')
export class Zone {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() code: string;
  @Column({ name: 'name_en' }) nameEn: string;
  @Column({ name: 'name_ur', type: 'varchar', nullable: true }) nameUr: string | null;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('depots')
@Index('uq_depots_one_central', ['isCentral'], { unique: true, where: 'is_central' })
export class Depot {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() code: string;
  @Column({ name: 'name_en' }) nameEn: string;
  @Column({ name: 'name_ur', type: 'varchar', nullable: true }) nameUr: string | null;
  /** The central warehouse is a depot with isCentral = true (exactly one). */
  @Column({ name: 'is_central', default: false }) isCentral: boolean;
  @Column({ type: 'varchar', nullable: true }) address: string | null;
  @Column({ default: true }) active: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('distributors')
export class Distributor {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() code: string;
  @Column({ name: 'business_name' }) businessName: string;
  @Column({ name: 'business_name_ur', type: 'varchar', nullable: true }) businessNameUr: string | null;
  @Column({ name: 'owner_name', type: 'varchar', nullable: true }) ownerName: string | null;
  @Column({ type: 'varchar', nullable: true }) cnic: string | null;
  @Column({ type: 'varchar', nullable: true }) phone: string | null;
  @Column({ type: 'varchar', nullable: true }) phone2: string | null;
  @Column({ type: 'varchar', nullable: true }) address: string | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lat: number | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lng: number | null;
  @Index() @Column({ name: 'zone_id', type: 'uuid' }) zoneId: string;
  @Index() @Column({ name: 'so_user_id', type: 'uuid', nullable: true }) soUserId: string | null;
  @Index() @Column({ name: 'depot_id', type: 'uuid' }) depotId: string;
  @ManyToOne(() => Zone, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'zone_id', foreignKeyConstraintName: 'fk_distributors_zone_id' }) zone?: Relation<Zone>;
  @ManyToOne(() => User, { onDelete: 'SET NULL', createForeignKeyConstraints: true }) @JoinColumn({ name: 'so_user_id', foreignKeyConstraintName: 'fk_distributors_so_user_id' }) so?: Relation<User>;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'depot_id', foreignKeyConstraintName: 'fk_distributors_depot_id' }) depot?: Relation<Depot>;
  @Column({ name: 'payment_terms', type: 'varchar', length: 10, default: 'advance' }) paymentTerms: 'advance' | 'credit';
  @Column({ name: 'credit_mode', type: 'varchar', length: 10, default: 'off' }) creditMode: CreditMode;
  @Column({ name: 'credit_limit', type: 'bigint', default: 0, transformer: paisaTransformer }) creditLimit: number;
  @Column({ name: 'credit_days', type: 'int', nullable: true }) creditDays: number | null;
  /** Order booking: when the invoice and shop balance are created. */
  @Column({ name: 'invoice_timing', type: 'varchar', length: 10, default: 'delivery' }) invoiceTiming: 'booking' | 'delivery';
  @Column({ type: 'varchar', length: 10, default: 'active' }) status: 'active' | 'inactive' | 'closed';
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** Route = "Area": a fixed list of shops visited on fixed weekdays (1 = Monday ... 7 = Sunday). */
@Entity('routes')
@Index(['distributorId', 'code'], { unique: true })
export class RouteEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @Column() code: string;
  @Column({ name: 'name_en' }) nameEn: string;
  @Column({ name: 'name_ur', type: 'varchar', nullable: true }) nameUr: string | null;
  @Column({ type: 'int', array: true, default: '{}' }) weekdays: number[];
  @Index() @Column({ name: 'salesman_user_id', type: 'uuid', nullable: true }) salesmanUserId: string | null;
  @Column({ default: true }) active: boolean;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_routes_distributor_id' }) distributor?: Relation<Distributor>;
  @ManyToOne(() => User, { onDelete: 'SET NULL', createForeignKeyConstraints: true }) @JoinColumn({ name: 'salesman_user_id', foreignKeyConstraintName: 'fk_routes_salesman_user_id' }) salesman?: Relation<User>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

@Entity('shops')
export class Shop {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() code: string;
  @Index() @Column({ name: 'distributor_id', type: 'uuid' }) distributorId: string;
  @Index() @Column({ name: 'route_id', type: 'uuid', nullable: true }) routeId: string | null;
  @Column({ name: 'visit_order', type: 'int', default: 0 }) visitOrder: number;
  @Column({ name: 'shop_name' }) shopName: string;
  @Column({ name: 'shop_name_ur', type: 'varchar', nullable: true }) shopNameUr: string | null;
  @Column({ name: 'owner_name', type: 'varchar', nullable: true }) ownerName: string | null;
  @Column({ type: 'varchar', nullable: true }) phone: string | null;
  @Column({ type: 'varchar', nullable: true }) whatsapp: string | null;
  @Column({ type: 'varchar', nullable: true }) address: string | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lat: number | null;
  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: numericTransformer }) lng: number | null;
  @Column({ type: 'varchar', length: 12, default: 'retail' }) category: 'wholesale' | 'retail' | 'hotel' | 'other';
  @Column({ name: 'credit_mode', type: 'varchar', length: 10, default: 'off' }) creditMode: CreditMode;
  @Column({ name: 'credit_limit', type: 'bigint', default: 0, transformer: paisaTransformer }) creditLimit: number;
  @Column({ name: 'receipt_pref', type: 'varchar', length: 10, default: 'both' }) receiptPref: 'paper' | 'whatsapp' | 'both';
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_shops_distributor_id' }) distributor?: Relation<Distributor>;
  @ManyToOne(() => RouteEntity, { onDelete: 'SET NULL', createForeignKeyConstraints: true }) @JoinColumn({ name: 'route_id', foreignKeyConstraintName: 'fk_shops_route_id' }) route?: Relation<RouteEntity>;
  /** pending = added in the field, waiting for distributor confirmation. */
  @Column({ type: 'varchar', length: 10, default: 'active' }) status: 'active' | 'pending' | 'inactive';
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
