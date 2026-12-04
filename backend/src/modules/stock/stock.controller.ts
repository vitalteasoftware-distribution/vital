import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { StockService } from './stock.service';
import { AdjustmentDto, DistributorCountDto, MovementQuery, ProductionInDto, StockQuery } from './stock.dto';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { SettingsService } from '../settings/settings.service';

class ExpiryQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(730) days?: number;
}

@Controller('stock')
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly settings: SettingsService,
  ) {}

  @Get() @RequirePermissions('stock.view')
  onHand(@Query() q: StockQuery, @CurrentUser() u: AuthUser) { return this.stock.onHand(q, u); }

  @Get('near-expiry') @RequirePermissions('stock.view')
  async nearExpiry(@Query() q: ExpiryQuery, @CurrentUser() u: AuthUser) {
    return this.stock.nearExpiry(q.days ?? (await this.settings.get<number>('stock.near_expiry_days')), u);
  }

  @Get('movements') @RequirePermissions('stock.view')
  movements(@Query() q: MovementQuery) { return this.stock.movementsOf(q.locationId, q.productId, q.from, q.to); }

  @Get('batches/:productId') @RequirePermissions('stock.view')
  batches(@Param('productId', new ParseUUIDPipe()) id: string) { return this.stock.batchesOf(id); }

  @Post('production-in') @RequirePermissions('stock.manage')
  productionIn(@Body() dto: ProductionInDto, @CurrentUser() u: AuthUser) { return this.stock.productionIn(dto, u); }

  @Post('distributor-count') @RequirePermissions('stock.count', 'stock.manage')
  count(@Body() dto: DistributorCountDto, @CurrentUser() u: AuthUser) { return this.stock.countDistributor(dto, u); }

  @Post('adjustments') @RequirePermissions('stock.manage')
  adjust(@Body() dto: AdjustmentDto, @CurrentUser() u: AuthUser) { return this.stock.adjust(dto, u); }
}
