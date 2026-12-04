import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type SchemeType = 'free_goods' | 'percent' | 'flat_per_outer' | 'order_percent';

/**
 * Company schemes (SRS 5.3). Rules by type (amounts in rupees):
 *  free_goods:     { buyQty, freeQty, freeProductId? }  per qualifying line: floor(qty/buyQty)*freeQty free (same product if none given)
 *  percent:        { percent }                           % off qualifying lines
 *  flat_per_outer: { amount }                            Rs off per carton/bag on qualifying lines
 *  order_percent:  { minOrderValue, percent }            % off the whole order when gross >= minOrderValue
 */
@Entity('schemes')
export class Scheme {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() code: string;
  @Column({ name: 'name_en' }) nameEn: string;
  @Column({ name: 'name_ur', type: 'varchar', nullable: true }) nameUr: string | null;
  /** primary = company -> distributor; trade = shop level (Phase 4). */
  @Column({ type: 'varchar', length: 10, default: 'primary' }) level: 'primary' | 'trade';
  @Column({ type: 'varchar', length: 16 }) type: SchemeType;
  @Column({ type: 'jsonb' }) rule: Record<string, number | string>;
  @Column({ name: 'start_date', type: 'date' }) startDate: string;
  @Column({ name: 'end_date', type: 'date' }) endDate: string;
  @Column({ default: true }) combinable: boolean;
  @Column({ default: true }) active: boolean;
  /** Empty = all products / zones / distributors. */
  @Column({ name: 'product_ids', type: 'uuid', array: true, default: '{}' }) productIds: string[];
  @Column({ name: 'zone_ids', type: 'uuid', array: true, default: '{}' }) zoneIds: string[];
  @Column({ name: 'distributor_ids', type: 'uuid', array: true, default: '{}' }) distributorIds: string[];
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
