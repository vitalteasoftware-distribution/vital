import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation } from 'typeorm';
import { Depot } from '../org/org.entities';
import { Product } from '../products/product.entities';
import { Batch } from '../stock/stock.entities';

export type TransferStatus = 'in_transit' | 'received' | 'received_short' | 'cancelled';

@Entity('transfers')
export class Transfer {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'transfer_no' }) transferNo: string;
  @Column({ name: 'from_depot_id', type: 'uuid' }) fromDepotId: string;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'from_depot_id', foreignKeyConstraintName: 'fk_transfers_from_depot_id' }) fromDepot?: Relation<Depot>;
  @Column({ name: 'to_depot_id', type: 'uuid' }) toDepotId: string;
  @ManyToOne(() => Depot, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'to_depot_id', foreignKeyConstraintName: 'fk_transfers_to_depot_id' }) toDepot?: Relation<Depot>;
  @Column({ type: 'varchar', length: 16 }) status: TransferStatus;
  @Column({ name: 'vehicle_no', type: 'varchar', nullable: true }) vehicleNo: string | null;
  @Column({ name: 'driver_name', type: 'varchar', nullable: true }) driverName: string | null;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'receive_note', type: 'varchar', nullable: true }) receiveNote: string | null;
  @Column({ name: 'sent_by', type: 'uuid' }) sentBy: string;
  @CreateDateColumn({ name: 'sent_at', type: 'timestamptz' }) sentAt: Date;
  @Column({ name: 'received_by', type: 'uuid', nullable: true }) receivedBy: string | null;
  @Column({ name: 'received_at', type: 'timestamptz', nullable: true }) receivedAt: Date | null;
}

@Entity('transfer_lines')
export class TransferLine {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'transfer_id', type: 'uuid' }) transferId: string;
  @ManyToOne(() => Transfer, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'transfer_id', foreignKeyConstraintName: 'fk_transfer_lines_transfer_id' }) transfer?: Relation<Transfer>;
  @Column({ name: 'product_id', type: 'uuid' }) productId: string;
  @ManyToOne(() => Product, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_transfer_lines_product_id' }) product?: Relation<Product>;
  @Column({ name: 'batch_id', type: 'uuid' }) batchId: string;
  @ManyToOne(() => Batch, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'fk_transfer_lines_batch_id' }) batch?: Relation<Batch>;
  /** Inner units. */
  @Column({ name: 'qty_sent', type: 'int' }) qtySent: number;
  @Column({ name: 'qty_received', type: 'int', nullable: true }) qtyReceived: number | null;
}
