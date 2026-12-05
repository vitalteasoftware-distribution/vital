import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApproveClaimDto, ClaimQuery, ClaimsService, CreateReturnClaimDto, ReceiveClaimDto, ZmSoClaimDto } from './claims.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

class NoteDto {
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}
const UUID = new ParseUUIDPipe();

@Controller('claims')
export class ClaimsController {
  constructor(private readonly claims: ClaimsService) {}

  @Get() @RequirePermissions('claims.view')
  list(@Query() q: ClaimQuery, @CurrentUser() u: AuthUser) { return this.claims.list(q, u); }
  @Get('counts') @RequirePermissions('claims.view')
  counts(@CurrentUser() u: AuthUser) { return this.claims.counts(u); }
  @Get('zm-so/preview') @RequirePermissions('claims.create')
  zmSoPreview(@Query('distributorId', UUID) distributorId: string, @Query('month') month: string, @CurrentUser() u: AuthUser) { return this.claims.zmSoPreview(distributorId, month, u); }
  @Post('zm-so') @RequirePermissions('claims.create')
  createZmSo(@Body() dto: ZmSoClaimDto, @CurrentUser() u: AuthUser) { return this.claims.createZmSo(dto, u); }
  @Get(':id') @RequirePermissions('claims.view')
  get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.claims.get(id, u); }
  @Post('returns') @RequirePermissions('claims.create')
  createReturn(@Body() dto: CreateReturnClaimDto, @CurrentUser() u: AuthUser) { return this.claims.createReturn(dto, u); }
  @Post(':id/verify') @HttpCode(200) @RequirePermissions('claims.verify')
  verify(@Param('id', UUID) id: string, @Body() dto: NoteDto, @CurrentUser() u: AuthUser) { return this.claims.verify(id, dto.note, u); }
  @Post(':id/receive') @HttpCode(200) @RequirePermissions('claims.receive')
  receive(@Param('id', UUID) id: string, @Body() dto: ReceiveClaimDto, @CurrentUser() u: AuthUser) { return this.claims.receive(id, dto, u); }
  @Post(':id/approve') @HttpCode(200) @RequirePermissions('claims.approve')
  approve(@Param('id', UUID) id: string, @Body() dto: ApproveClaimDto, @CurrentUser() u: AuthUser) { return this.claims.approve(id, dto, u); }
}
