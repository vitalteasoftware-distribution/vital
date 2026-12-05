import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { TargetsService } from './targets.service';
import { DailyReportsService } from './daily-reports.service';
import { CommsService } from './comms.service';
import { DashboardService } from './dashboard.service';
import { TICKET_CATEGORIES, TargetLevel, TicketStatus } from './control.entities';
import { pkToday } from './sales-sql';

const UUID = new ParseUUIDPipe();
const LEVELS = ['company', 'zone', 'so', 'distributor', 'salesman'];

class MonthQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsIn(LEVELS) level?: TargetLevel;
}
class TargetLineDto {
  @IsOptional() @IsUUID() refId?: string | null;
  @IsNumber() @Min(0) kg: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amount: number;
}
class SetTargetsDto {
  @Matches(/^\d{4}-\d{2}$/) month: string;
  @IsIn(LEVELS) level: TargetLevel;
  @IsArray() @ArrayMaxSize(3000) @ValidateNested({ each: true }) @Type(() => TargetLineDto) lines: TargetLineDto[];
}

@Controller('targets')
export class TargetsController {
  constructor(private readonly targets: TargetsService) {}
  @Get() @RequirePermissions('targets.view', 'targets.manage', 'targets.salesmen')
  get(@Query() q: MonthQuery, @CurrentUser() u: AuthUser) {
    return this.targets.achievement(q.month ?? pkToday().slice(0, 7), q.level ?? (u.scope === 'distributor' || u.scope === 'salesman' ? 'salesman' : 'distributor'), u);
  }
  @Put() @RequirePermissions('targets.manage', 'targets.salesmen')
  set(@Body() dto: SetTargetsDto, @CurrentUser() u: AuthUser) { return this.targets.set(dto.month, dto.level, dto.lines, u); }
}

class DateQuery {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsUUID() soUserId?: string;
}
class SubmitReportDto {
  @IsOptional() @IsString() @MaxLength(4000) remarks?: string;
}
class CommentDto {
  @IsString() @IsNotEmpty() @MaxLength(2000) comment: string;
}

@Controller('daily-reports')
export class DailyReportsController {
  constructor(private readonly reports: DailyReportsService) {}
  /** ZM / Owner: all SOs for the day. */
  @Get() @RequirePermissions('dailyreports.view')
  board(@Query() q: DateQuery, @CurrentUser() u: AuthUser) { return this.reports.board(q.date ?? pkToday(), u); }
  /** One SO's report: the SO's own, or ?soUserId= for ZM / Owner. */
  @Get('detail') @RequirePermissions('dailyreports.view', 'dailyreports.submit')
  detail(@Query() q: DateQuery, @CurrentUser() u: AuthUser) { return this.reports.get(q.date ?? pkToday(), u, q.soUserId); }
  @Put(':date') @RequirePermissions('dailyreports.submit')
  submit(@Param('date') date: string, @Body() dto: SubmitReportDto, @CurrentUser() u: AuthUser) {
    return this.reports.submit(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : pkToday(), dto.remarks, u);
  }
  @Post(':id/comment') @HttpCode(200) @RequirePermissions('dailyreports.comment')
  comment(@Param('id', UUID) id: string, @Body() dto: CommentDto, @CurrentUser() u: AuthUser) { return this.reports.comment(id, dto.comment, u); }
}

class TicketDto {
  @IsIn(TICKET_CATEGORIES as unknown as string[]) category: string;
  @IsString() @IsNotEmpty() @MaxLength(150) subject: string;
  @IsString() @IsNotEmpty() @MaxLength(4000) description: string;
  @IsOptional() @IsObject() context?: Record<string, unknown>;
  @IsOptional() @IsUUID() screenshotFileId?: string;
}
class TicketQuery {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsIn(['true', 'false']) mine?: string;
}
class ReplyDto {
  @IsOptional() @IsString() @MaxLength(4000) body?: string;
  @IsOptional() @IsIn(['open', 'in_progress', 'resolved', 'closed']) status?: TicketStatus;
}
class RateDto {
  @IsInt() @Min(1) @Max(5) rating: number;
}

@Controller('tickets')
export class TicketsController {
  constructor(private readonly comms: CommsService) {}
  @Post() @RequirePermissions('tickets.create', 'tickets.manage')
  create(@Body() dto: TicketDto, @CurrentUser() u: AuthUser) { return this.comms.createTicket(dto, u); }
  @Get() @RequirePermissions('tickets.create', 'tickets.manage')
  list(@Query() q: TicketQuery, @CurrentUser() u: AuthUser) { return this.comms.listTickets({ status: q.status, mine: q.mine === 'true' }, u); }
  @Get(':id') @RequirePermissions('tickets.create', 'tickets.manage')
  get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.comms.getTicket(id, u); }
  @Post(':id/reply') @HttpCode(200) @RequirePermissions('tickets.create', 'tickets.manage')
  reply(@Param('id', UUID) id: string, @Body() dto: ReplyDto, @CurrentUser() u: AuthUser) { return this.comms.reply(id, dto.body, dto.status, u); }
  @Post(':id/rate') @HttpCode(200) @RequirePermissions('tickets.create')
  rate(@Param('id', UUID) id: string, @Body() dto: RateDto, @CurrentUser() u: AuthUser) { return this.comms.rate(id, dto.rating, u); }
}

class AudienceDto {
  @IsOptional() @IsArray() @IsString({ each: true }) roles?: string[];
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) zoneIds?: string[];
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) distributorIds?: string[];
  @IsOptional() @IsUUID() soUserId?: string;
}
class AnnouncementDto {
  @IsString() @IsNotEmpty() @MaxLength(150) title: string;
  @IsString() @IsNotEmpty() @MaxLength(4000) body: string;
  @IsOptional() @ValidateNested() @Type(() => AudienceDto) audience?: AudienceDto;
  @IsOptional() @IsDateString() expiresAt?: string;
}
class ReadDto {
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) ids?: string[];
}

@Controller()
export class CommsController {
  constructor(private readonly comms: CommsService) {}
  /** Every signed-in user: my unread announcements and notifications. */
  @Get('inbox')
  inbox(@CurrentUser() u: AuthUser) { return this.comms.inbox(u); }
  @Post('inbox/announcements/:id/read') @HttpCode(200)
  readAnnouncement(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.comms.markAnnouncementRead(id, u); }
  @Post('inbox/notifications/read') @HttpCode(200)
  readNotifications(@Body() dto: ReadDto, @CurrentUser() u: AuthUser) { return this.comms.markNotificationsRead(u, dto.ids); }

  @Get('announcements') @RequirePermissions('announcements.manage')
  list() { return this.comms.listAnnouncements(); }
  @Post('announcements') @RequirePermissions('announcements.manage')
  create(@Body() dto: AnnouncementDto, @CurrentUser() u: AuthUser) { return this.comms.createAnnouncement(dto, u); }
  @Post('announcements/:id/expire') @HttpCode(200) @RequirePermissions('announcements.manage')
  expire(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.comms.expireAnnouncement(id, u); }
}

class TransferDto {
  @IsUUID() fromDistributorId: string;
  @IsUUID() toDistributorId: string;
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) routeIds?: string[];
  @IsOptional() @IsBoolean() moveSalesmen?: boolean;
  @IsOptional() @IsBoolean() closeOld?: boolean;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}

@Controller()
export class DashboardController {
  constructor(private readonly dash: DashboardService) {}
  @Get('dashboard') @RequirePermissions('dashboard.view')
  owner(@CurrentUser() u: AuthUser) { return this.dash.owner(u); }
  @Get('dashboard/alerts') @RequirePermissions('dashboard.view')
  alerts(@CurrentUser() u: AuthUser) { return this.dash.alerts(u); }
  @Get('monitoring') @RequirePermissions('monitoring.view')
  monitoring() { return this.dash.monitoring(); }
  @Get('territory-transfers') @RequirePermissions('territory.transfer')
  transfers() { return this.dash.listTransfers(); }
  @Get('territory-transfers/:id') @RequirePermissions('territory.transfer')
  transfer(@Param('id', UUID) id: string) { return this.dash.getTransfer(id); }
  @Post('territory-transfers') @RequirePermissions('territory.transfer')
  doTransfer(@Body() dto: TransferDto, @CurrentUser() u: AuthUser) { return this.dash.transfer(dto, u); }
}
