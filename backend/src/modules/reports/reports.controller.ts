import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { IsDateString, IsIn, IsOptional } from 'class-validator';
import { GROUPS, GroupBy, Report, ReportsService } from './reports.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { today } from '../../common/qty';

class RangeQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(GROUPS as unknown as string[]) groupBy?: GroupBy;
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
  @Get('in-transit')
  async inTransit(@Query() q: RangeQuery, @CurrentUser() u: AuthUser, @Res() res: Response) {
    return this.send(await this.reports.inTransit(u), q, res, 'in-transit');
  }
}
