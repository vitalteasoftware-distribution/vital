import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { Depot, Distributor, Zone } from '../org/org.entities';
import { Role } from '../rbac/role.entity';
import { numericTransformer } from '../../common/money';

export type UserStatus = 'active' | 'blocked' | 'inactive';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column() username: string;
  @Column({ name: 'full_name' }) fullName: string;
  @Column({ name: 'full_name_ur', type: 'varchar', nullable: true }) fullNameUr: string | null;
  @Column({ type: 'varchar', nullable: true }) phone: string | null;
  @Column({ name: 'password_hash' }) passwordHash: string;
  @Column({ name: 'must_change_password', default: true }) mustChangePassword: boolean;
  @Column({ type: 'varchar', length: 2, default: 'en' }) language: 'en' | 'ur';
  @Column({ type: 'varchar', length: 10, default: 'active' }) status: UserStatus;

  @ManyToOne(() => Role, { eager: true }) @JoinColumn({ name: 'role_id' }) role: Role;
  @Column({ name: 'role_id' }) roleId: string;

  /** Hierarchy links (which ones are used depends on the role). */
  @Column({ name: 'zone_id', type: 'uuid', nullable: true }) zoneId: string | null;
  @Column({ name: 'depot_id', type: 'uuid', nullable: true }) depotId: string | null;
  @Column({ name: 'distributor_id', type: 'uuid', nullable: true }) distributorId: string | null;
  /** SO -> ZM; salesman -> (none, distributor owns them). */
  @Column({ name: 'supervisor_id', type: 'uuid', nullable: true }) supervisorId: string | null;

  @ManyToOne(() => Zone, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'zone_id', foreignKeyConstraintName: 'fk_users_zone_id' }) zone?: Relation<Zone>;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'depot_id', foreignKeyConstraintName: 'fk_users_depot_id' }) depot?: Relation<Depot>;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'distributor_id', foreignKeyConstraintName: 'fk_users_distributor_id' }) distributor?: Relation<Distributor>;
  @ManyToOne(() => User, { onDelete: 'SET NULL', createForeignKeyConstraints: true }) @JoinColumn({ name: 'supervisor_id', foreignKeyConstraintName: 'fk_users_supervisor_id' }) supervisor?: Relation<User>;
  @Column({ name: 'vehicle_no', type: 'varchar', nullable: true }) vehicleNo: string | null;
  /** Optional max distributor-discount % a salesman may give (set by distributor). */
  @Column({ name: 'discount_cap_pct', type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: numericTransformer })
  discountCapPct: number | null;

  @Column({ name: 'failed_logins', default: 0 }) failedLogins: number;
  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true }) lockedUntil: Date | null;
  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true }) lastLoginAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
