import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { IsDefined } from 'class-validator';
import { SettingsService } from './settings.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

class SetSettingDto {
  @IsDefined() value: unknown;
}

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermissions('settings.view')
  all() {
    return this.settings.all();
  }

  @Put(':key')
  @RequirePermissions('settings.manage')
  set(@Param('key') key: string, @Body() dto: SetSettingDto, @CurrentUser() user: AuthUser) {
    return this.settings.set(key, dto.value, user);
  }
}
