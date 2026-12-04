import { Body, Controller, Get, HttpCode, Ip, Post, Put } from '@nestjs/common';
import { AuthService } from './auth.service';
import { ChangePasswordDto, LanguageDto, LoginDto, RefreshDto } from './auth.dto';
import { AllowPendingPassword, AuthUser, CurrentUser, Public } from '../../common/auth-user';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Ip() ip: string) {
    return this.auth.login(dto, ip);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @AllowPendingPassword()
  @Post('logout')
  @HttpCode(200)
  async logout(@CurrentUser() user: AuthUser) {
    await this.auth.logout(user);
    return { ok: true };
  }

  @AllowPendingPassword()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.profile(user.id);
  }

  @AllowPendingPassword()
  @Post('change-password')
  @HttpCode(200)
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user, dto);
  }

  @AllowPendingPassword()
  @Put('language')
  language(@CurrentUser() user: AuthUser, @Body() dto: LanguageDto) {
    return this.auth.setLanguage(user, dto.language);
  }
}
