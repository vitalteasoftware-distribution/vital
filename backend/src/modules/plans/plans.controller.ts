import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { IsBoolean, IsDateString, IsOptional, IsUUID } from 'class-validator';
import { MissedDto, PlanLineDto, PlanQuery, PlanReportQuery, PlansService } from './plans.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { ReportsService } from '../reports/reports.service';

class LineParams {
  @IsDateString() date: string;
  @IsUUID() distributorId: string;
}
class CreateOrderFromPlanDto {
  @IsOptional() @IsBoolean() submit?: boolean;
}

@Controller('deposit-plans')
export class PlansController {
  constructor(
    private readonly plans: PlansService,
    private readonly reports: ReportsService,
  ) {}

  @Get() @RequirePermissions('plans.view')
  day(@Query() q: PlanQuery, @CurrentUser() u: AuthUser) { return this.plans.day(q, u); }

  @Get('report') @RequirePermissions('plans.view', 'reports.view')
  async report(@Query() q: PlanReportQuery & { format?: string; lang?: 'en' | 'ur' }, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const r = await this.plans.report(q, u);
    if (q.format !== 'xlsx') return res.json(r);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vital-tea-deposit-plan.xlsx"`);
    res.send(await this.reports.toXlsx(r as any, q.lang === 'ur' ? 'ur' : 'en'));
  }

  @Put(':date/:distributorId') @RequirePermissions('plans.manage')
  upsert(@Param() p: LineParams, @Body() dto: PlanLineDto, @CurrentUser() u: AuthUser) {
    return this.plans.upsert(p.date, p.distributorId, dto, u);
  }

  @Post(':date/:distributorId/missed-reason') @HttpCode(200) @RequirePermissions('plans.manage')
  missed(@Param() p: LineParams, @Body() dto: MissedDto, @CurrentUser() u: AuthUser) {
    return this.plans.missed(p.date, p.distributorId, dto.reason, u);
  }

  @Post(':date/:distributorId/order') @HttpCode(200) @RequirePermissions('orders.create')
  order(@Param() p: LineParams, @Body() dto: CreateOrderFromPlanDto, @CurrentUser() u: AuthUser) {
    return this.plans.createOrder(p.date, p.distributorId, dto.submit ?? false, u);
  }
}
