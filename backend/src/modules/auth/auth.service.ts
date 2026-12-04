import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { IsNull, Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { Device } from './device.entity';
import { Session } from './session.entity';
import { ChangePasswordDto, LoginDto } from './auth.dto';
import { AppError } from '../../common/app-error';
import { assertStrongPassword, hashPassword, verifyPassword } from '../../common/password';
import { AuditService } from '../audit/audit.service';
import { SettingsService } from '../settings/settings.service';
import { AuthUser } from '../../common/auth-user';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export interface AccessPayload {
  sub: string;
  sid: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Device) private readonly devices: Repository<Device>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  async login(dto: LoginDto, ip?: string) {
    const username = dto.username.trim().toLowerCase();
    const user = await this.users.findOne({ where: { username } });
    if (!user) {
      await this.audit.log({ action: 'login_failed', entity: 'user', entityId: null, after: { username, ip } });
      throw new AppError('INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      throw new AppError('ACCOUNT_LOCKED', HttpStatus.UNAUTHORIZED, { minutes });
    }
    if (!(await verifyPassword(dto.password, user.passwordHash))) {
      const max = await this.settings.get<number>('security.max_failed_logins');
      const lockMinutes = await this.settings.get<number>('security.lock_minutes');
      user.failedLogins += 1;
      if (max > 0 && user.failedLogins >= max) {
        user.lockedUntil = new Date(Date.now() + lockMinutes * 60000);
        user.failedLogins = 0;
      }
      await this.users.update(user.id, { failedLogins: user.failedLogins, lockedUntil: user.lockedUntil });
      await this.audit.log({ action: 'login_failed', entity: 'user', entityId: user.id, after: { ip } });
      if (user.lockedUntil && user.lockedUntil > new Date())
        throw new AppError('ACCOUNT_LOCKED', HttpStatus.UNAUTHORIZED, { minutes: lockMinutes });
      throw new AppError('INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED);
    }
    if (user.status !== 'active') throw new AppError('ACCOUNT_DISABLED', HttpStatus.UNAUTHORIZED);

    const device = await this.bindDevice(user, dto);
    await this.users.update(user.id, { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() });
    const tokens = await this.issueSession(user, device);
    await this.audit.log({ actor: { id: user.id, deviceRowId: device.id, ip }, action: 'login', entity: 'user', entityId: user.id });
    return { ...tokens, user: await this.profile(user.id) };
  }

  /** Field roles: one active phone per account. Office roles: any number of PCs. */
  private async bindDevice(user: User, dto: LoginDto): Promise<Device> {
    const existing = await this.devices.findOne({ where: { userId: user.id, deviceId: dto.deviceId } });
    if (user.role.bindDevice) {
      const active = await this.devices.findOne({ where: { userId: user.id, active: true } });
      if (active && active.deviceId !== dto.deviceId) throw new AppError('DEVICE_MISMATCH', HttpStatus.FORBIDDEN);
    }
    const device = existing ?? this.devices.create({ userId: user.id, deviceId: dto.deviceId, platform: dto.platform });
    Object.assign(device, {
      name: dto.deviceName ?? device.name ?? null,
      platform: dto.platform,
      appVersion: dto.appVersion ?? null,
      active: true,
      lastSeenAt: new Date(),
    });
    return this.devices.save(device);
  }

  private async issueSession(user: User, device: Device) {
    const refreshToken = randomBytes(48).toString('base64url');
    const days = Number(this.config.get('REFRESH_TOKEN_DAYS') ?? 30);
    const session = await this.sessions.save(
      this.sessions.create({
        userId: user.id,
        deviceRowId: device.id,
        refreshHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + days * 86400000),
      }),
    );
    const accessToken = await this.jwt.signAsync({ sub: user.id, sid: session.id } satisfies AccessPayload);
    return { accessToken, refreshToken, expiresIn: this.config.get('ACCESS_TOKEN_TTL') ?? '15m' };
  }

  /** Rotates the refresh token. A reused (old) token is rejected. */
  async refresh(refreshToken: string) {
    const session = await this.sessions.findOne({ where: { refreshHash: sha256(refreshToken), revokedAt: IsNull() } });
    if (!session || session.expiresAt < new Date()) throw new AppError('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
    const user = await this.users.findOne({ where: { id: session.userId } });
    const device = await this.devices.findOne({ where: { id: session.deviceRowId } });
    if (!user || user.status !== 'active' || !device?.active) {
      await this.sessions.update(session.id, { revokedAt: new Date() });
      throw new AppError('ACCOUNT_DISABLED', HttpStatus.UNAUTHORIZED);
    }
    const next = randomBytes(48).toString('base64url');
    session.refreshHash = sha256(next);
    await this.sessions.save(session);
    await this.devices.update(device.id, { lastSeenAt: new Date() });
    const accessToken = await this.jwt.signAsync({ sub: user.id, sid: session.id } satisfies AccessPayload);
    return { accessToken, refreshToken: next, expiresIn: this.config.get('ACCESS_TOKEN_TTL') ?? '15m' };
  }

  async logout(user: AuthUser) {
    await this.sessions.update(user.sessionId, { revokedAt: new Date() });
  }

  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    const u = await this.users.findOneOrFail({ where: { id: user.id } });
    if (!(await verifyPassword(dto.currentPassword, u.passwordHash))) throw new AppError('WRONG_CURRENT_PASSWORD', 422);
    assertStrongPassword(dto.newPassword);
    await this.users.update(u.id, { passwordHash: await hashPassword(dto.newPassword), mustChangePassword: false });
    // Sign out every other session.
    await this.sessions
      .createQueryBuilder()
      .update()
      .set({ revokedAt: () => 'now()' })
      .where('user_id = :id AND id <> :sid AND revoked_at IS NULL', { id: u.id, sid: user.sessionId })
      .execute();
    await this.audit.log({ actor: user, action: 'password_change', entity: 'user', entityId: u.id });
    return { ok: true };
  }

  async setLanguage(user: AuthUser, language: 'en' | 'ur') {
    await this.users.update(user.id, { language });
    return this.profile(user.id);
  }

  async profile(userId: string) {
    const u = await this.users.findOneOrFail({ where: { id: userId } });
    return {
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      fullNameUr: u.fullNameUr,
      phone: u.phone,
      language: u.language,
      mustChangePassword: u.mustChangePassword,
      role: { code: u.role.code, nameEn: u.role.nameEn, nameUr: u.role.nameUr, scope: u.role.scope },
      permissions: u.role.permissions,
      zoneId: u.zoneId,
      depotId: u.depotId,
      distributorId: u.distributorId,
      supervisorId: u.supervisorId,
    };
  }

  /** Used by the guard on every request. */
  async resolve(payload: AccessPayload): Promise<{ user: User; session: Session } | null> {
    const session = await this.sessions.findOne({ where: { id: payload.sid, userId: payload.sub } });
    if (!session) return null;
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user) return null;
    return { user, session };
  }
}
