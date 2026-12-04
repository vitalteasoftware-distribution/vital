import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { FieldService } from './field.service';
import { BillQuery, CreateLoadDto, DayQuery, DecideDto, DiscountQuery, PushDto, RuleDto, SettleDto, StartDayDto } from './field.dto';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

const UUID = new ParseUUIDPipe();

@Controller('field')
export class FieldController {
  constructor(private readonly field: FieldService) {}

  // Salesman phone
  @Get('pull') @RequirePermissions('field.sell')
  pull(@CurrentUser() u: AuthUser) { return this.field.pull(u); }
  @Post('push') @HttpCode(200) @RequirePermissions('field.sell')
  push(@Body() dto: PushDto, @CurrentUser() u: AuthUser) { return this.field.push(u, dto.events); }
  @Post('days/start') @HttpCode(200) @RequirePermissions('field.sell')
  start(@Body() dto: StartDayDto, @CurrentUser() u: AuthUser) { return this.field.startDay(u, dto.remarks); }
  @Post('loads/:id/confirm') @HttpCode(200) @RequirePermissions('field.sell')
  confirmLoad(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.field.confirmLoad(id, u); }

  // Distributor: loads and day closing
  @Get('loads') @RequirePermissions('loads.manage', 'field.sell', 'secondary.view')
  loads(@Query() q: DayQuery, @CurrentUser() u: AuthUser) { return this.field.listLoads(u, q.date); }
  @Get('loads/suggest/:salesmanUserId') @RequirePermissions('loads.manage')
  suggest(@Param('salesmanUserId', UUID) id: string, @CurrentUser() u: AuthUser) { return this.field.loadSuggestion(id, u); }
  @Get('loads/:id') @RequirePermissions('loads.manage', 'field.sell', 'secondary.view')
  load(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.field.getLoad(id, u); }
  @Post('loads') @RequirePermissions('loads.manage')
  createLoad(@Body() dto: CreateLoadDto, @CurrentUser() u: AuthUser) { return this.field.createLoad(dto, u); }
  @Get('days') @RequirePermissions('dayclose.manage', 'secondary.view')
  days(@Query() q: DayQuery, @CurrentUser() u: AuthUser) { return this.field.daysBoard(u, q.date); }
  @Get('days/:id/summary') @RequirePermissions('dayclose.manage', 'secondary.view')
  summary(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.field.closingSummary(id, u); }
  @Post('days/:id/settle') @HttpCode(200) @RequirePermissions('dayclose.manage')
  settle(@Param('id', UUID) id: string, @Body() dto: SettleDto, @CurrentUser() u: AuthUser) { return this.field.settle(id, dto, u); }

  // SO / ZM: discounts given in their name
  @Get('discounts') @RequirePermissions('discounts.decide')
  discounts(@Query() q: DiscountQuery, @CurrentUser() u: AuthUser) { return this.field.myDiscounts(u, q.status); }
  @Post('discounts/:id/confirm') @HttpCode(200) @RequirePermissions('discounts.decide')
  confirm(@Param('id', UUID) id: string, @Body() dto: DecideDto, @CurrentUser() u: AuthUser) { return this.field.decide(id, true, dto.reason, u); }
  @Post('discounts/:id/reject') @HttpCode(200) @RequirePermissions('discounts.decide')
  reject(@Param('id', UUID) id: string, @Body() dto: DecideDto, @CurrentUser() u: AuthUser) { return this.field.decide(id, false, dto.reason, u); }
  @Get('discount-rules') @RequirePermissions('discounts.rules')
  rules(@CurrentUser() u: AuthUser) { return this.field.rules(u); }
  @Put('discount-rules') @RequirePermissions('discounts.rules')
  setRule(@Body() dto: RuleDto, @CurrentUser() u: AuthUser) { return this.field.setRule(u, dto.soUserId, dto.confirmationRequired); }

  // Secondary sales (company view only)
  @Get('bills') @RequirePermissions('secondary.view', 'field.sell')
  bills(@Query() q: BillQuery, @CurrentUser() u: AuthUser) { return this.field.bills(q, u); }
}
