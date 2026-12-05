import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Relation, UpdateDateColumn } from 'typeorm';
import { User } from '../users/user.entity';
import { Distributor } from '../org/org.entities';
import { numericTransformer, paisaTransformer } from '../../common/money';

export type TargetLevel = 'company' | 'zone' | 'so' | 'distributor' | 'salesman';

/** Monthly target (SRS 10.1). Company has no ref; ZM targets are zone targets. */
@Entity('targets')
@Index(['month', 'level'])
export class Target {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'char', length: 7 }) month: string;
  @Column({ type: 'varchar', length: 12 }) level: TargetLevel;
  @Column({ name: 'ref_id', type: 'uuid', nullable: true }) refId: string | null;
  @Column({ type: 'numeric', precision: 14, scale: 3, default: 0, transformer: numericTransformer }) kg: number;
  @Column({ type: 'bigint', default: 0, transformer: paisaTransformer }) amount: number;
  @Column({ name: 'set_by', type: 'uuid' }) setBy: string;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/** SO's evening report (SRS 10.2): figures build themselves; the SO adds remarks and submits. */
@Entity('daily_reports')
@Index(['soUserId', 'reportDate'], { unique: true })
export class DailyReport {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'so_user_id', type: 'uuid' }) soUserId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'so_user_id', foreignKeyConstraintName: 'fk_daily_reports_so' }) so?: Relation<User>;
  @Column({ name: 'report_date', type: 'date' }) reportDate: string;
  @Column({ type: 'text', nullable: true }) remarks: string | null;
  /** Figures as they were at submission. */
  @Column({ type: 'jsonb', default: '{}' }) snapshot: Record<string, unknown>;
  @Column({ name: 'submitted_at', type: 'timestamptz' }) submittedAt: Date;
  @Column({ name: 'zm_comment', type: 'text', nullable: true }) zmComment: string | null;
  @Column({ name: 'comment_by', type: 'uuid', nullable: true }) commentBy: string | null;
  @Column({ name: 'comment_at', type: 'timestamptz', nullable: true }) commentAt: Date | null;
}

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export const TICKET_CATEGORIES = ['login', 'balance', 'sync', 'order', 'printer', 'app_error', 'other'] as const;
export const TECH_CATEGORIES = ['login', 'sync', 'printer', 'app_error'];

/** Help desk ticket (SRS 11.3). */
@Entity('tickets')
@Index(['status'])
export class Ticket {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'ticket_no' }) ticketNo: string;
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_tickets_user' }) user?: Relation<User>;
  @Column({ type: 'varchar', length: 12 }) category: string;
  @Column({ type: 'varchar', length: 150 }) subject: string;
  @Column({ type: 'text' }) description: string;
  @Column({ type: 'varchar', length: 12, default: 'open' }) status: TicketStatus;
  /** App version, platform, phone model, last sync: filled in by the app. */
  @Column({ type: 'jsonb', default: '{}' }) context: Record<string, unknown>;
  @Column({ name: 'screenshot_file_id', type: 'uuid', nullable: true }) screenshotFileId: string | null;
  @Column({ type: 'smallint', nullable: true }) rating: number | null;
  @Column({ name: 'assigned_to', type: 'uuid', nullable: true }) assignedTo: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true }) resolvedAt: Date | null;
}

@Entity('ticket_messages')
export class TicketMessage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index() @Column({ name: 'ticket_id', type: 'uuid' }) ticketId: string;
  @ManyToOne(() => Ticket, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'ticket_id', foreignKeyConstraintName: 'fk_ticket_messages_ticket' }) ticket?: Relation<Ticket>;
  @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @ManyToOne(() => User, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_ticket_messages_user' }) user?: Relation<User>;
  @Column({ type: 'text' }) body: string;
  /** Status change carried by this message, if any. */
  @Column({ type: 'varchar', length: 12, nullable: true }) status: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

export interface Audience {
  roles?: string[];
  zoneIds?: string[];
  distributorIds?: string[];
  soUserId?: string | null;
}

/** Message to a group of users (SRS 11.6). */
@Entity('announcements')
export class Announcement {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 150 }) title: string;
  @Column({ type: 'text' }) body: string;
  @Column({ type: 'jsonb', default: '{}' }) audience: Audience;
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true }) expiresAt: Date | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

@Entity('announcement_reads')
@Index(['announcementId', 'userId'], { unique: true })
export class AnnouncementRead {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'announcement_id', type: 'uuid' }) announcementId: string;
  @ManyToOne(() => Announcement, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'announcement_id', foreignKeyConstraintName: 'fk_announcement_reads_announcement' }) announcement?: Relation<Announcement>;
  @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @CreateDateColumn({ name: 'read_at', type: 'timestamptz' }) readAt: Date;
}

/** In-app notification for one user (ticket answered, SO report missing, …). */
@Entity('notifications')
@Index(['userId', 'readAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @ManyToOne(() => User, { onDelete: 'CASCADE' }) @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_notifications_user' }) user?: Relation<User>;
  /** Message code, translated by the app with params. */
  @Column({ type: 'varchar', length: 40 }) kind: string;
  @Column({ type: 'jsonb', default: '{}' }) params: Record<string, unknown>;
  /** Avoids sending the same reminder twice. */
  @Column({ name: 'dedupe_key', type: 'varchar', nullable: true, unique: true }) dedupeKey: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @Column({ name: 'read_at', type: 'timestamptz', nullable: true }) readAt: Date | null;
}

/** Shops/routes/salesmen moved from one distributor to another (SRS 11.7). */
@Entity('territory_transfers')
export class TerritoryTransfer {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Index({ unique: true }) @Column({ name: 'transfer_no' }) transferNo: string;
  @Column({ name: 'from_distributor_id', type: 'uuid' }) fromDistributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'from_distributor_id', foreignKeyConstraintName: 'fk_territory_transfers_from' }) fromDistributor?: Relation<Distributor>;
  @Column({ name: 'to_distributor_id', type: 'uuid' }) toDistributorId: string;
  @ManyToOne(() => Distributor, { onDelete: 'RESTRICT' }) @JoinColumn({ name: 'to_distributor_id', foreignKeyConstraintName: 'fk_territory_transfers_to' }) toDistributor?: Relation<Distributor>;
  @Column({ type: 'jsonb' }) details: {
    routes: Array<{ id: string; code: string; name: string }>;
    shops: Array<{ id: string; code: string; name: string; balance: number }>;
    salesmen: Array<{ id: string; name: string }>;
    closedOld: boolean;
  };
  @Column({ name: 'shop_balance_total', type: 'bigint', default: 0, transformer: paisaTransformer }) shopBalanceTotal: number;
  @Column({ type: 'varchar', nullable: true }) note: string | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
