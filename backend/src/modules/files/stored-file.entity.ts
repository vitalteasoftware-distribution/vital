import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Uploaded proof: deposit slips, payment screenshots, cheque and return photos. */
@Entity('stored_files')
export class StoredFile {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'file_name' }) fileName: string;
  @Column({ type: 'varchar', length: 100 }) mime: string;
  @Column({ type: 'int' }) size: number;
  @Column({ name: 'storage_key' }) storageKey: string;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
