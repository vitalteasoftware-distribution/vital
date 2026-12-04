import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Permission, ScopeType } from './permissions';

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ unique: true }) code: string;
  @Column({ name: 'name_en' }) nameEn: string;
  @Column({ name: 'name_ur' }) nameUr: string;
  @Column({ type: 'varchar', length: 20 }) scope: ScopeType;
  @Column({ name: 'bind_device', default: false }) bindDevice: boolean;
  @Column({ name: 'is_system', default: false }) isSystem: boolean;
  @Column({ type: 'text', array: true, default: '{}' }) permissions: Permission[];
  /** The default permissions last applied by the system; used to add new defaults without undoing the Admin's removals. */
  @Column({ name: 'seeded_permissions', type: 'text', array: true, default: '{}' }) seededPermissions: Permission[];
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
