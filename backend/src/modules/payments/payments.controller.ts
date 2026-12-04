import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CreatePaymentDto, NoteDto, PaymentQuery, PaymentsService } from './payments.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

const UUID = new ParseUUIDPipe();

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get() @RequirePermissions('payments.view')
  list(@Query() q: PaymentQuery, @CurrentUser() u: AuthUser) { return this.payments.list(q, u); }
  @Get(':id') @RequirePermissions('payments.view')
  get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.payments.get(id, u); }
  @Post() @RequirePermissions('payments.create')
  create(@Body() dto: CreatePaymentDto, @CurrentUser() u: AuthUser) { return this.payments.create(dto, u); }

  @Post(':id/verify') @HttpCode(200) @RequirePermissions('payments.verify')
  verify(@Param('id', UUID) id: string, @Body() dto: NoteDto, @CurrentUser() u: AuthUser) { return this.payments.act(id, 'verify', dto.note, u); }
  @Post(':id/reject') @HttpCode(200) @RequirePermissions('payments.verify')
  reject(@Param('id', UUID) id: string, @Body() dto: NoteDto, @CurrentUser() u: AuthUser) { return this.payments.act(id, 'reject', dto.note, u); }
  @Post(':id/deposit') @HttpCode(200) @RequirePermissions('payments.verify')
  deposit(@Param('id', UUID) id: string, @Body() dto: NoteDto, @CurrentUser() u: AuthUser) { return this.payments.act(id, 'deposit', dto.note, u); }
  @Post(':id/clear') @HttpCode(200) @RequirePermissions('payments.verify')
  clear(@Param('id', UUID) id: string, @Body() dto: NoteDto, @CurrentUser() u: AuthUser) { return this.payments.act(id, 'clear', dto.note, u); }
  @Post(':id/bounce') @HttpCode(200) @RequirePermissions('payments.verify')
  bounce(@Param('id', UUID) id: string, @Body() dto: NoteDto, @CurrentUser() u: AuthUser) { return this.payments.act(id, 'bounce', dto.note, u); }
}
