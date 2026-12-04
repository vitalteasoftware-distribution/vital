import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ArrayUnique, IsArray, IsIn } from 'class-validator';
import { Role } from './role.entity';
import { ALL_PERMISSIONS, Permission, PERMISSIONS } from './permissions';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { AuditService } from '../audit/audit.service';

class RolePermissionsDto {
  @IsArray() @ArrayUnique() @IsIn(ALL_PERMISSIONS, { each: true }) permissions: Permission[];
}

@Controller()
export class RbacController {
  constructor(
    @InjectRepository(Role) private readonly roles: Repository<Role>,
    private readonly audit: AuditService,
  ) {}

  /** Every logged-in user can read the role list (needed for dropdowns and labels). */
  @Get('roles')
  list() {
    return this.roles.find({ order: { code: 'ASC' } });
  }

  @Get('permissions') @RequirePermissions('roles.manage')
  catalogue() {
    return Object.entries(PERMISSIONS).map(([code, description]) => ({ code, description }));
  }

  @Patch('roles/:code/permissions') @RequirePermissions('roles.manage')
  async setPermissions(@Param('code') code: string, @Body() dto: RolePermissionsDto, @CurrentUser() u: AuthUser) {
    const role = await this.roles.findOne({ where: { code } });
    if (!role) throw AppError.notFound('role');
    if (role.code === 'admin') throw AppError.hierarchy('The admin role always has every permission.');
    const before = { permissions: role.permissions };
    role.permissions = dto.permissions;
    await this.roles.save(role);
    await this.audit.log({ actor: u, action: 'update', entity: 'role', entityId: role.id, before, after: { permissions: role.permissions } });
    return role;
  }
}
