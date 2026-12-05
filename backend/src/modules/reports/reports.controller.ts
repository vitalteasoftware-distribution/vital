import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { IsDateString, IsIn, IsOptional } from 'class-validator';
import { GROUPS, GroupBy, Report, ReportsService, SECONDARY_GROUPS, SecondaryGroup } from './reports.service';
import { Matches } from 'class-validator';
import { TargetLevel } from '../control/control.entities';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { today } from '../../common/qty';

class RangeQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(GROUPS as unknown as string[]) groupBy?: GroupBy;
  @IsOptional() @IsIn(['json', 'xlsx']) format?: 'json' | 'xlsx';
  @IsOptional() @IsIn(['en', 'ur']) lang?: 'en' | 'ur';
}

class SecondaryQuery extends RangeQuery {
  @IsOptional() @IsIn(SECONDARY_GROUPS as unknown as string[]) by?: SecondaryGroup;
}
class TargetReportQuery {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsIn(['company', 'zone', 'so', 'distributor', 'salesman']) level?: TargetLevel;
  @IsOptional() @IsIn(['json', 'xlsx']) format?: 'json' | 'xlsx';
  @IsOptional() @IsIn(['en', 'ur']) lang?: 'en' | 'ur';
}

const monthStart = () => `${today().slice(0, 8)}01`;

@Controller('reports')
@RequirePermissions('reports.view')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  private async send(report: Report, q: RangeQuery, res: Response, name: string) {
    if (q.format !== 'xlsx') return res.json(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vital-tea-${name}-${today()}.xlsx"`);
    res.send(await this.reports.toXlsx(report, q.lang ?? 'en'));
  }

  @Get('primary-sales')
  async primarySales(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.primarySales(q.from ?? monthStart(), q.to ?? today(), q.groupBy ?? 'distributor', u), q, res, 'primary-sales');
  }
  @Get('receivables')
  async receivables(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.receivables(u), q, res, 'receivables');
  }
  @Get('collections')
  async collections(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.collections(q.from ?? monthStart(), q.to ?? today(), u), q, res, 'collections');
  }
  @Get('secondary-sales')
  async secondary(@Query() q: SecondaryQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.secondarySales(q.from ?? monthStart(), q.to ?? today(), q.by ?? 'distributor', u), q, res, 'secondary-sales');
  }
  @Get('shop-ageing')
  async ageing(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.shopAgeing(u), q, res, 'shop-ageing');
  }
  @Get('field-activity')
  async field(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.fieldActivity(q.from ?? monthStart(), q.to ?? today(), u), q, res, 'field-activity');
  }
  @Get('booked-delivered')
  async bookedDelivered(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.bookedVsDelivered(q.from ?? monthStart(), q.to ?? today(), u), q, res, 'booked-delivered');
  }
  @Get('day-closing')
  async dayClosing(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.dayClosing(q.from ?? monthStart(), q.to ?? today(), u), q, res, 'day-closing');
  }
  @Get('discounts')
  async discounts(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.discounts(q.from ?? monthStart(), q.to ?? today(), u), q, res, 'discounts');
  }
  @Get('shop-returns')
  async returns(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.returns(q.from ?? monthStart(), q.to ?? today(), u), q, res, 'shop-returns');
  }
  @Get('targets')
  async targets(@Query() q: TargetReportQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.targetsReport(q.month ?? today().slice(0, 7), q.level ?? 'distributor', u), q as RangeQuery, res, 'targets');
  }
  @Get('in-transit')
  async inTransit(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.inTransit(u), q, res, 'in-transit');
  }
}
