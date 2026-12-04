import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { User } from './user.entity';
import { Role } from '../rbac/role.entity';
import { Device } from '../auth/device.entity';
import { Session } from '../auth/session.entity';
import { Depot, Distributor, Zone } from '../org/org.entities';
import { CreateUserDto, UpdateUserDto, UserQuery } from './users.dto';
import { AppError } from '../../common/app-error';
import { AuthUser, hasPermission } from '../../common/auth-user';
import { assertStrongPassword, hashPassword, temporaryPassword } from '../../common/password';
import { AuditService } from '../audit/audit.service';
import { ScopeService } from '../org/scope.service';
import { pageOf } from '../../common/pagination';

/** What each role must (and must not) be linked to in the hierarchy. */
const LINKS: Record<string, Array<'zoneId' | 'depotId' | 'distributorId'>> = {
  zm: ['zoneId'],
  so: ['zoneId'],
  depot_keeper: ['depotId'],
  distributor: ['distributorId'],
  salesman: ['distributorId'],
};

export type PublicUser = Omit<User, 'passwordHash' | 'role'> & { role: { code: string; nameEn: string; nameUr: string } };

export const publicUser = (u: User, devices: Device[] = []) => {
  const { passwordHash, role, ...rest } = u;
  void passwordHash;
  const active = devices.find((d) => d.active && d.userId === u.id);
  return {
    ...rest,
    role: { code: role.code, nameEn: role.nameEn, nameUr: role.nameUr },
    device: active ? { name: active.name, platform: active.platform, appVersion: active.appVersion, lastSeenAt: active.lastSeenAt } : null,
  };
};

@Injectable()
export class UsersService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    private readonly audit: AuditService,
    private readonly scope: ScopeService,
  ) {}

  /** Which users the caller can see, as SQL on alias "u". */
  private visibility(user: AuthUser): { sql: string; params: Record<string, unknown> } | null {
    const dc = this.scope.distributorCondition(user, 'vd');
    switch (user.scope) {
      case 'all':
        return null;
      case 'zone':
        return { sql: `(u.zone_id = :vz OR u.distributor_id IN (SELECT vd.id FROM distributors vd WHERE ${dc!.sql}))`, params: { vz: user.zoneId, ...dc!.params } };
      case 'so':
        return { sql: `(u.id = :vme OR u.distributor_id IN (SELECT vd.id FROM distributors vd WHERE ${dc!.sql}))`, params: { vme: user.id, ...dc!.params } };
      case 'depot':
        return { sql: `(u.id = :vme OR u.depot_id = :vdep)`, params: { vme: user.id, vdep: user.depotId } };
      case 'distributor':
        return { sql: `(u.distributor_id = :vdist)`, params: { vdist: user.distributorId } };
      case 'salesman':
        return { sql: `(u.id = :vme)`, params: { vme: user.id } };
    }
  }

  async list(q: UserQuery, actor: AuthUser) {
    const qb = this.users.createQueryBuilder('u').leftJoinAndSelect('u.role', 'role').orderBy('u.fullName', 'ASC');
    const v = this.visibility(actor);
    if (v) qb.andWhere(v.sql, v.params);
    if (q.roleCode) qb.andWhere('role.code = :rc', { rc: q.roleCode });
    if (q.zoneId) qb.andWhere('u.zone_id = :z', { z: q.zoneId });
    if (q.distributorId) qb.andWhere('u.distributor_id = :d', { d: q.distributorId });
    if (q.status) qb.andWhere('u.status = :st', { st: q.status });
    if (q.q) qb.andWhere('(u.username ILIKE :q OR u.full_name ILIKE :q OR u.phone ILIKE :q)', { q: `%${q.q}%` });
    const [items, total] = await qb.skip((q.page - 1) * q.pageSize).take(q.pageSize).getManyAndCount();
    const devices = items.length ? await this.devices.createQueryBuilder('d').where('d.user_id IN (:...ids) AND d.active', { ids: items.map((i) => i.id) }).getMany() : [];
    return pageOf(items.map((u) => publicUser(u, devices)), total, q);
  }

  async get(id: string, actor: AuthUser) {
    const u = await this.findVisible(id, actor);
    const devices = await this.devices.find({ where: { userId: id } });
    return { ...publicUser(u, devices), devices };
  }

  private async findVisible(id: string, actor: AuthUser): Promise<User> {
    const qb = this.users.createQueryBuilder('u').leftJoinAndSelect('u.role', 'role').where('u.id = :id', { id });
    const v = this.visibility(actor);
    if (v) qb.andWhere(v.sql, v.params);
    const u = await qb.getOne();
    if (!u) throw AppError.notFound('user');
    return u;
  }

  /** users.manage may create any role; a distributor with salesmen.manage may create only its own salesmen. */
  private assertMayManage(actor: AuthUser, roleCode: string, distributorId?: string | null) {
    if (hasPermission(actor, 'users.manage')) return;
    if (hasPermission(actor, 'salesmen.manage') && roleCode === 'salesman' && distributorId && distributorId === actor.distributorId) return;
    throw new AppError('ROLE_NOT_ALLOWED', HttpStatus.FORBIDDEN);
  }

  private async validateLinks(m: EntityManager, role: Role, data: Partial<User>) {
    const needed = LINKS[role.code] ?? [];
    for (const k of ['zoneId', 'depotId', 'distributorId'] as const) {
      if (needed.includes(k)) {
        if (!data[k]) throw AppError.hierarchy(`${role.nameEn} must have ${k.replace('Id', '')} selected.`);
      } else data[k] = null;
    }
    if (data.zoneId && !(await m.getRepository(Zone).exists({ where: { id: data.zoneId } }))) throw AppError.notFound('zone');
    if (data.depotId && !(await m.getRepository(Depot).exists({ where: { id: data.depotId } }))) throw AppError.notFound('depot');
    if (data.distributorId && !(await m.getRepository(Distributor).exists({ where: { id: data.distributorId } })))
      throw AppError.notFound('distributor');
    if (role.code === 'so' && data.supervisorId) {
      const zm = await m.getRepository(User).findOne({ where: { id: data.supervisorId } });
      if (!zm || zm.role.code !== 'zm' || zm.zoneId !== data.zoneId) throw AppError.hierarchy('Supervisor must be the ZM of the same zone.');
    } else if (role.code !== 'so') data.supervisorId = null;
    if (role.code !== 'salesman') {
      data.vehicleNo = null;
      data.discountCapPct = null;
    }
  }

  async create(dto: CreateUserDto, actor: AuthUser) {
    const role = await this.roles.findOne({ where: { code: dto.roleCode } });
    if (!role) throw AppError.notFound('role');
    this.assertMayManage(actor, role.code, dto.distributorId);
    const username = dto.username.trim().toLowerCase();
    if (await this.users.exists({ where: { username } })) throw AppError.exists('user', 'username');
    const password = dto.password || temporaryPassword();
    if (dto.password) assertStrongPassword(dto.password);

    return this.ds.transaction(async (m) => {
      const { roleCode, password: _p, ...rest } = dto;
      void roleCode;
      void _p;
      const data: Partial<User> = { ...rest, username, roleId: role.id, passwordHash: await hashPassword(password), mustChangePassword: true };
      await this.validateLinks(m, role, data);
      const repo = m.getRepository(User);
      const saved = await repo.save(repo.create(data));
      const full = await repo.findOneOrFail({ where: { id: saved.id } });
      await this.audit.log({ actor, action: 'create', entity: 'user', entityId: saved.id, after: full }, m);
      return { user: publicUser(full), temporaryPassword: dto.password ? undefined : password };
    });
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser) {
    const cur = await this.findVisible(id, actor);
    const role = dto.roleCode ? await this.roles.findOne({ where: { code: dto.roleCode } }) : cur.role;
    if (!role) throw AppError.notFound('role');
    this.assertMayManage(actor, cur.role.code, cur.distributorId);
    this.assertMayManage(actor, role.code, dto.distributorId === undefined ? cur.distributorId : dto.distributorId);
    return this.ds.transaction(async (m) => {
      const { roleCode, ...rest } = dto;
      void roleCode;
      const before = { ...cur, role: undefined };
      const data: Partial<User> = { ...cur, ...rest, roleId: role.id, role };
      await this.validateLinks(m, role, data);
      const repo = m.getRepository(User);
      await repo.save(data);
      const full = await repo.findOneOrFail({ where: { id } });
      await this.audit.log({ actor, action: 'update', entity: 'user', entityId: id, before, after: { ...full, role: undefined } }, m);
      return publicUser(full);
    });
  }

  private async revokeSessions(m: EntityManager, userId: string) {
    await m.getRepository(Session).update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  async setStatus(id: string, status: 'active' | 'blocked' | 'inactive', actor: AuthUser) {
    const cur = await this.findVisible(id, actor);
    this.assertMayManage(actor, cur.role.code, cur.distributorId);
    if (cur.id === actor.id) throw AppError.hierarchy('You cannot change your own status.');
    return this.ds.transaction(async (m) => {
      await m.getRepository(User).update(id, { status });
      if (status !== 'active') await this.revokeSessions(m, id);
      await this.audit.log({ actor, action: 'status', entity: 'user', entityId: id, before: { status: cur.status }, after: { status } }, m);
      return { id, status };
    });
  }

  async resetPassword(id: string, actor: AuthUser) {
    const cur = await this.findVisible(id, actor);
    if (!hasPermission(actor, 'devices.reset')) this.assertMayManage(actor, cur.role.code, cur.distributorId);
    const password = temporaryPassword();
    await this.ds.transaction(async (m) => {
      await m.getRepository(User).update(id, { passwordHash: await hashPassword(password), mustChangePassword: true, failedLogins: 0, lockedUntil: null });
      await this.revokeSessions(m, id);
      await this.audit.log({ actor, action: 'password_reset', entity: 'user', entityId: id }, m);
    });
    return { temporaryPassword: password };
  }

  /** Unlinks the phone; the user can log in on a new phone. */
  async resetDevice(id: string, actor: AuthUser) {
    const cur = await this.findVisible(id, actor);
    if (!hasPermission(actor, 'devices.reset')) this.assertMayManage(actor, cur.role.code, cur.distributorId);
    await this.ds.transaction(async (m) => {
      await m.getRepository(Device).update({ userId: id, active: true }, { active: false });
      await this.revokeSessions(m, id);
      await this.audit.log({ actor, action: 'device_reset', entity: 'user', entityId: id }, m);
    });
    return { ok: true };
  }
}
