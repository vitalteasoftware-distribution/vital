import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { AuthUser, hasPermission } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { nextDocNo } from '../numbering/numbering';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { FilesService } from '../files/files.service';
import { User } from '../users/user.entity';
import { Distributor } from '../org/org.entities';
import { Announcement, AnnouncementRead, Audience, Notification, TECH_CATEGORIES, Ticket, TicketMessage, TicketStatus } from './control.entities';

/** Allowed status moves on a ticket (SRS 11.3): Open → In progress → Resolved → Closed; resolved can reopen. */
const NEXT: Record<TicketStatus, TicketStatus[]> = {
  open: ['in_progress', 'resolved', 'closed'],
  in_progress: ['resolved', 'closed'],
  resolved: ['closed', 'in_progress'],
  closed: [],
};

@Injectable()
export class CommsService {
  constructor(
    private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly files: FilesService,
  ) {}

  // ------------------------------------------------------------------ help desk
  async createTicket(dto: { category: string; subject: string; description: string; context?: Record<string, unknown>; screenshotFileId?: string }, user: AuthUser) {
    if (dto.screenshotFileId) await this.files.assertUsable(dto.screenshotFileId, user);
    const t = await this.ds.transaction(async (m) => {
      const u = await m.getRepository(User).findOneByOrFail({ id: user.id });
      const context: Record<string, unknown> = { ...(dto.context ?? {}), role: user.roleCode, lastLoginAt: u.lastLoginAt };
      const lastSync = await m.query(`SELECT MAX(received_at) AS t FROM sync_events WHERE user_id = $1`, [user.id]);
      if (lastSync[0]?.t) context.lastSync = lastSync[0].t;
      return m.getRepository(Ticket).save(
        m.getRepository(Ticket).create({
          ticketNo: await nextDocNo(m, 'TKT'), userId: user.id, category: dto.category, subject: dto.subject.trim(), description: dto.description.trim(),
          status: 'open', context, screenshotFileId: dto.screenshotFileId ?? null,
        }),
      );
    });
    // Admins see every ticket; IT support also gets the technical ones (SRS 11.3).
    const roles = TECH_CATEGORIES.includes(dto.category) ? ['admin', 'it_support'] : ['admin'];
    await this.notifyRoles(roles, 'ticket_new', { no: t.ticketNo, subject: t.subject, ticketId: t.id }, user.id);
    return this.getTicket(t.id, user);
  }

  private async notifyRoles(roles: string[], kind: string, params: Record<string, unknown>, except?: string) {
    await this.ds.query(
      `INSERT INTO notifications (user_id, kind, params)
       SELECT u.id, $2, $3 FROM users u JOIN roles r ON r.id = u.role_id WHERE r.code = ANY($1) AND u.status = 'active' AND u.id <> COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000')`,
      [roles, kind, JSON.stringify(params), except ?? null],
    );
  }

  private async ticketFor(id: string, user: AuthUser) {
    const t = await this.ds.getRepository(Ticket).findOne({ where: { id }, relations: { user: true } });
    if (!t) throw AppError.notFound('ticket');
    if (t.userId !== user.id && !hasPermission(user, 'tickets.manage')) throw AppError.outOfScope();
    return t;
  }

  async getTicket(id: string, user: AuthUser) {
    const t = await this.ticketFor(id, user);
    const msgs = await this.ds.getRepository(TicketMessage).find({ where: { ticketId: id }, relations: { user: true }, order: { createdAt: 'ASC' } });
    return {
      ...this.ticketView(t, await this.flagHours()),
      messages: msgs.map((x) => ({ id: x.id, body: x.body, status: x.status, createdAt: x.createdAt, user: { id: x.user!.id, fullName: x.user!.fullName, fullNameUr: x.user!.fullNameUr, mine: x.userId === user.id } })),
    };
  }

  private async flagHours() {
    return this.settings.get<number>('helpdesk.flag_after_hours');
  }

  private ticketView(t: Ticket, flagHours: number) {
    const { user, ...rest } = t;
    const open = t.status === 'open' || t.status === 'in_progress';
    return {
      ...rest,
      user: user ? { id: user.id, username: user.username, fullName: user.fullName, fullNameUr: user.fullNameUr, roleCode: user.role?.code, phone: user.phone } : undefined,
      overdue: open && Date.now() - new Date(t.createdAt).getTime() > flagHours * 3600_000,
    };
  }

  async listTickets(q: { status?: string; mine?: boolean }, user: AuthUser) {
    const qb = this.ds.getRepository(Ticket).createQueryBuilder('t').leftJoinAndSelect('t.user', 'u').leftJoinAndSelect('u.role', 'r').orderBy('t.createdAt', 'DESC').take(300);
    if (q.mine || !hasPermission(user, 'tickets.manage')) qb.where('t.user_id = :me', { me: user.id });
    else if (user.roleCode === 'it_support') qb.where('t.category IN (:...tech)', { tech: TECH_CATEGORIES });
    if (q.status) qb.andWhere('t.status = ANY(:st)', { st: q.status.split(',') });
    const h = await this.flagHours();
    const rows = (await qb.getMany()).map((t) => this.ticketView(t, h));
    return { items: rows, counts: { open: rows.filter((r) => r.status === 'open').length, inProgress: rows.filter((r) => r.status === 'in_progress').length, overdue: rows.filter((r) => r.overdue).length } };
  }

  /** A reply, optionally moving the status. The other side is notified. */
  async reply(id: string, body: string | undefined, status: TicketStatus | undefined, user: AuthUser) {
    const t = await this.ticketFor(id, user);
    const staff = hasPermission(user, 'tickets.manage');
    if (status) {
      if (!staff && !(t.userId === user.id && (status === 'closed' || (t.status === 'resolved' && status === 'in_progress')))) throw AppError.forbidden();
      if (!NEXT[t.status].includes(status)) throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'ticket', status: t.status });
    }
    if (!body?.trim() && !status) throw new AppError('VALIDATION_FAILED', 422);
    if (t.status === 'closed') throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'ticket', status: t.status });
    await this.ds.transaction(async (m) => {
      await m.getRepository(TicketMessage).insert({ ticketId: id, userId: user.id, body: body?.trim() ?? '', status: status ?? null });
      if (status) await m.getRepository(Ticket).update(id, { status, resolvedAt: status === 'resolved' ? new Date() : t.resolvedAt, assignedTo: staff ? user.id : t.assignedTo });
      else if (staff && t.status === 'open') await m.getRepository(Ticket).update(id, { status: 'in_progress', assignedTo: user.id });
      else await m.getRepository(Ticket).update(id, { updatedAt: new Date() });
      if (t.userId !== user.id) {
        await m.getRepository(Notification).insert({ userId: t.userId, kind: status ? `ticket_${status}` : 'ticket_reply', params: { no: t.ticketNo, ticketId: t.id } });
      } else if (t.assignedTo) {
        await m.getRepository(Notification).insert({ userId: t.assignedTo, kind: 'ticket_reply', params: { no: t.ticketNo, ticketId: t.id } });
      }
    });
    return this.getTicket(id, user);
  }

  async rate(id: string, rating: number, user: AuthUser) {
    const t = await this.ticketFor(id, user);
    if (t.userId !== user.id) throw AppError.forbidden();
    if (!['resolved', 'closed'].includes(t.status)) throw new AppError('INVALID_STATE', HttpStatus.CONFLICT, { entity: 'ticket', status: t.status });
    await this.ds.getRepository(Ticket).update(id, { rating: Math.max(1, Math.min(5, Math.round(rating))), status: 'closed' });
    return this.getTicket(id, user);
  }

  // ------------------------------------------------------------------ announcements
  async createAnnouncement(dto: { title: string; body: string; audience?: Audience; expiresAt?: string }, user: AuthUser) {
    const a = await this.ds.getRepository(Announcement).save({
      title: dto.title.trim(), body: dto.body.trim(), audience: dto.audience ?? {}, expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null, createdBy: user.id,
    });
    await this.audit.log({ actor: user, action: 'create', entity: 'announcement', entityId: a.id, after: a });
    return a;
  }

  async listAnnouncements() {
    const rows = await this.ds.query(
      `SELECT a.*, (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id)::int AS reads FROM announcements a ORDER BY a.created_at DESC LIMIT 200`,
    );
    return rows.map((a: any) => ({ id: a.id, title: a.title, body: a.body, audience: a.audience, expiresAt: a.expires_at, createdAt: a.created_at, reads: a.reads }));
  }

  async expireAnnouncement(id: string, user: AuthUser) {
    await this.ds.getRepository(Announcement).update(id, { expiresAt: new Date() });
    await this.audit.log({ actor: user, action: 'update', entity: 'announcement', entityId: id, after: { expired: true } });
    return { id };
  }

  /** Does the announcement's audience include this user? */
  private async matches(a: Announcement, u: User, dist: Distributor | null) {
    const au = a.audience ?? {};
    if (au.roles?.length && !au.roles.includes(u.role.code)) return false;
    const zone = u.zoneId ?? dist?.zoneId ?? null;
    if (au.zoneIds?.length && !(zone && au.zoneIds.includes(zone))) return false;
    if (au.distributorIds?.length && !(u.distributorId && au.distributorIds.includes(u.distributorId))) return false;
    if (au.soUserId && !(u.id === au.soUserId || dist?.soUserId === au.soUserId)) return false;
    return true;
  }

  /** What the app shows on its home screen: unread announcements for me and my notifications. */
  async inbox(user: AuthUser) {
    const u = await this.ds.getRepository(User).findOneByOrFail({ id: user.id });
    const dist = u.distributorId ? await this.ds.getRepository(Distributor).findOneBy({ id: u.distributorId }) : null;
    const anns = await this.ds
      .getRepository(Announcement)
      .createQueryBuilder('a')
      .where('(a.expires_at IS NULL OR a.expires_at > now())')
      .andWhere('a.created_at > :since', { since: new Date(Date.now() - 60 * 86400_000) })
      .orderBy('a.created_at', 'DESC')
      .getMany();
    const mine = [];
    for (const a of anns) if (await this.matches(a, u, dist)) mine.push(a);
    const reads = mine.length ? await this.ds.getRepository(AnnouncementRead).find({ where: { userId: user.id, announcementId: In(mine.map((a) => a.id)) } }) : [];
    const notes = await this.ds.getRepository(Notification).find({ where: { userId: user.id }, order: { createdAt: 'DESC' }, take: 50 });
    const announcements = mine.map((a) => ({ id: a.id, title: a.title, body: a.body, createdAt: a.createdAt, read: reads.some((r) => r.announcementId === a.id) }));
    return {
      announcements,
      notifications: notes.map((n) => ({ id: n.id, kind: n.kind, params: n.params, createdAt: n.createdAt, read: n.readAt != null })),
      unread: announcements.filter((a) => !a.read).length + notes.filter((n) => !n.readAt).length,
    };
  }

  async markAnnouncementRead(id: string, user: AuthUser) {
    await this.ds.query(`INSERT INTO announcement_reads (announcement_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, user.id]);
    return { id };
  }

  async markNotificationsRead(user: AuthUser, ids?: string[]) {
    const where = ids?.length ? { userId: user.id, id: In(ids), readAt: IsNull() } : { userId: user.id, readAt: IsNull() };
    await this.ds.getRepository(Notification).update(where, { readAt: new Date() });
    return { ok: true };
  }
}
