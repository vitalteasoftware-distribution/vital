import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation } from 'typeorm';
import { User } from '../users/user.entity';

export type ImportType = 'shops' | 'distributor_balances' | 'products' | 'users';
export interface ImportRowError {
  row: number;
  column: string;
  message: string;
}

@Entity('import_jobs')
export class ImportJob {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 30 }) type: ImportType;
  @Column({ name: 'file_name' }) fileName: string;
  @Column({ type: 'varchar', length: 12 }) status: 'validated' | 'has_errors' | 'committed';
  @Column({ name: 'cutoff_date', type: 'date', nullable: true }) cutoffDate: string | null;
  @Column({ name: 'rows_total', type: 'int' }) rowsTotal: number;
  @Column({ type: 'jsonb', default: '[]' }) errors: ImportRowError[];
  /** Parsed, validated rows waiting for commit. */
  @Column({ type: 'jsonb', default: '[]' }) rows: Record<string, unknown>[];
  @Column({ type: 'jsonb', nullable: true }) result: Record<string, unknown> | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT', createForeignKeyConstraints: true }) @JoinColumn({ name: 'created_by', foreignKeyConstraintName: 'fk_import_jobs_created_by' }) creator?: Relation<User>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'committed_at', type: 'timestamptz', nullable: true }) committedAt: Date | null;
}
