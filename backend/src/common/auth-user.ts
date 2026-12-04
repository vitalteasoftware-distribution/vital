import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Permission, ScopeType } from '../modules/rbac/permissions';

/** The logged-in user, as attached to the request by AuthGuard. */
export interface AuthUser {
  id: string;
  username: string;
  roleCode: string;
  scope: ScopeType;
  permissions: Permission[];
  zoneId: string | null;
  depotId: string | null;
  distributorId: string | null;
  language: 'en' | 'ur';
  sessionId: string;
  deviceRowId: string;
  ip?: string;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

export const IS_PUBLIC = 'isPublic';
/** Route needs no login. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const ALLOW_PENDING_PASSWORD = 'allowPendingPassword';
/** Route works even while the user must still change a temporary password. */
export const AllowPendingPassword = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);

export const PERMISSIONS_KEY = 'permissions';
/** User needs ANY of the listed permissions. */
export const RequirePermissions = (...perms: Permission[]) => SetMetadata(PERMISSIONS_KEY, perms);

export const hasPermission = (u: AuthUser, p: Permission) => u.permissions.includes(p);
