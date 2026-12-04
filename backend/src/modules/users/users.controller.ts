import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { UsersService } from './users.service';
import { CreateUserDto, StatusDto, UpdateUserDto, UserQuery } from './users.dto';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

const UUID = new ParseUUIDPipe();

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get() @RequirePermissions('users.view')
  list(@Query() q: UserQuery, @CurrentUser() u: AuthUser) { return this.users.list(q, u); }

  @Get(':id') @RequirePermissions('users.view')
  get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.users.get(id, u); }

  @Post() @RequirePermissions('users.manage', 'salesmen.manage')
  create(@Body() dto: CreateUserDto, @CurrentUser() u: AuthUser) { return this.users.create(dto, u); }

  @Patch(':id') @RequirePermissions('users.manage', 'salesmen.manage')
  update(@Param('id', UUID) id: string, @Body() dto: UpdateUserDto, @CurrentUser() u: AuthUser) { return this.users.update(id, dto, u); }

  @Post(':id/status') @HttpCode(200) @RequirePermissions('users.manage', 'salesmen.manage')
  status(@Param('id', UUID) id: string, @Body() dto: StatusDto, @CurrentUser() u: AuthUser) { return this.users.setStatus(id, dto.status, u); }

  @Post(':id/reset-password') @HttpCode(200) @RequirePermissions('devices.reset', 'users.manage', 'salesmen.manage')
  resetPassword(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.users.resetPassword(id, u); }

  @Post(':id/reset-device') @HttpCode(200) @RequirePermissions('devices.reset', 'users.manage', 'salesmen.manage')
  resetDevice(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.users.resetDevice(id, u); }
}
