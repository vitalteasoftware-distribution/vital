import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { ReceiveTransferDto, SendTransferDto, TransferQuery, TransfersService } from './transfers.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

class ReasonDto {
  @IsString() @MaxLength(250) reason: string;
}
const UUID = new ParseUUIDPipe();

@Controller('transfers')
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}

  @Get() @RequirePermissions('stock.view')
  list(@Query() q: TransferQuery, @CurrentUser() u: AuthUser) { return this.transfers.list(q, u); }
  @Get(':id') @RequirePermissions('stock.view')
  get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.transfers.get(id, u); }
  @Post() @RequirePermissions('transfers.manage')
  send(@Body() dto: SendTransferDto, @CurrentUser() u: AuthUser) { return this.transfers.send(dto, u); }
  @Post(':id/receive') @HttpCode(200) @RequirePermissions('transfers.receive')
  receive(@Param('id', UUID) id: string, @Body() dto: ReceiveTransferDto, @CurrentUser() u: AuthUser) { return this.transfers.receive(id, dto, u); }
  @Post(':id/cancel') @HttpCode(200) @RequirePermissions('transfers.manage')
  cancel(@Param('id', UUID) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) { return this.transfers.cancel(id, dto.reason, u); }
}
