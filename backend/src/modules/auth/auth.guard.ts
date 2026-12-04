import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AccessPayload, AuthService } from './auth.service';
import { ALLOW_PENDING_PASSWORD, AuthUser, IS_PUBLIC, PERMISSIONS_KEY } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { Permission } from '../rbac/permissions';
import { SettingsService } from '../settings/settings.service';
import { compareVersions } from '../../common/version';

/**
 * Global guard, in order:
 * 1. Rejects app versions older than the minimum (header X-App-Version + X-Platform).
 * 2. Validates the access token and the session, and that the account is still active.
 * 3. Blocks everything except password change while a temporary password is in use.
 * 4. Checks the route's required permissions.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
    private readonly settings: SettingsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [ctx.getHandler(), ctx.getClass()]);

    const platform = String(req.headers['x-platform'] ?? '').toLowerCase();
    const version = req.headers['x-app-version'] as string | undefined;
    if (platform && version) {
      const mins = await this.settings.get<Record<string, string>>('app.min_version');
      const min = mins[platform];
      if (min && compareVersions(version, min) < 0) throw new AppError('APP_UPDATE_REQUIRED', 426 as HttpStatus, { min });
    }

    if (meta<boolean>(IS_PUBLIC)) return true;

    const header = req.headers.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) throw new AppError('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(header.slice(7));
    } catch {
      throw new AppError('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
    }
    const resolved = await this.auth.resolve(payload);
    if (!resolved) throw new AppError('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);
    const { user, session } = resolved;
    // ACCOUNT_DISABLED tells the phone app to wipe its local business data.
    if (user.status !== 'active') throw new AppError('ACCOUNT_DISABLED', HttpStatus.UNAUTHORIZED);
    if (session.revokedAt) throw new AppError('UNAUTHORIZED', HttpStatus.UNAUTHORIZED);

    const authUser: AuthUser = {
      id: user.id,
      username: user.username,
      roleCode: user.role.code,
      scope: user.role.scope,
      permissions: user.role.permissions,
      zoneId: user.zoneId,
      depotId: user.depotId,
      distributorId: user.distributorId,
      language: user.language,
      sessionId: session.id,
      deviceRowId: session.deviceRowId,
      ip: req.ip,
    };
    req.user = authUser;

    if (user.mustChangePassword && !meta<boolean>(ALLOW_PENDING_PASSWORD))
      throw new AppError('PASSWORD_CHANGE_REQUIRED', HttpStatus.FORBIDDEN);

    const needed = meta<Permission[]>(PERMISSIONS_KEY);
    if (needed?.length && !needed.some((p) => authUser.permissions.includes(p))) throw AppError.forbidden();
    return true;
  }
}
