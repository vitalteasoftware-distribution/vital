import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation } from 'typeorm';
import { User } from '../users/user.entity';
import { Device } from './device.entity';

/** A login session; holds the hash of the current refresh token (rotated on every refresh). */
@Entity('sessions')
export class Session {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ name: 'device_row_id', type: 'uuid' }) deviceRowId: string;
  @ManyToOne(() => User, { onDelete: 'CASCADE', createForeignKeyConstraints: true }) @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_sessions_user_id' }) user?: Relation<User>;
  @ManyToOne(() => Device, { onDelete: 'CASCADE', createForeignKeyConstraints: true }) @JoinColumn({ name: 'device_row_id', foreignKeyConstraintName: 'fk_sessions_device_row_id' }) device?: Relation<Device>;
  @Index({ unique: true }) @Column({ name: 'refresh_hash' }) refreshHash: string;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
