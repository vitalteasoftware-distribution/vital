import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { OrgService } from './org.service';
import {
  DepotDto, DistributorDto, DistributorQuery, OpeningBalanceDto, RouteDto, ShopDto, ShopQuery, StatementQuery,
  UpdateDepotDto, UpdateDistributorDto, UpdateRouteDto, UpdateShopDto, UpdateZoneDto, ZoneDto,
} from './org.dto';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { IsIn } from 'class-validator';

class DistributorSettingsDto {
  @IsIn(['booking', 'delivery']) invoiceTiming: 'booking' | 'delivery';
}
import { LedgerService } from '../ledger/ledger.service';
import { ScopeService } from './scope.service';
import { toPaisa } from '../../common/money';

const UUID = new ParseUUIDPipe();

@Controller()
export class OrgController {
  constructor(
    private readonly org: OrgService,
    private readonly ledger: LedgerService,
    private readonly scope: ScopeService,
  ) {}

  // Zones
  @Get('zones') @RequirePermissions('org.view')
  listZones() { return this.org.listZones(); }
  @Post('zones') @RequirePermissions('org.manage')
  createZone(@Body() dto: ZoneDto, @CurrentUser() u: AuthUser) { return this.org.createZone(dto, u); }
  @Patch('zones/:id') @RequirePermissions('org.manage')
  updateZone(@Param('id', UUID) id: string, @Body() dto: UpdateZoneDto, @CurrentUser() u: AuthUser) { return this.org.updateZone(id, dto, u); }

  // Depots
  @Get('depots') @RequirePermissions('org.view')
  listDepots(@CurrentUser() u: AuthUser) { return this.org.listDepots(u); }
  @Post('depots') @RequirePermissions('org.manage')
  createDepot(@Body() dto: DepotDto, @CurrentUser() u: AuthUser) { return this.org.createDepot(dto, u); }
  @Patch('depots/:id') @RequirePermissions('org.manage')
  updateDepot(@Param('id', UUID) id: string, @Body() dto: UpdateDepotDto, @CurrentUser() u: AuthUser) { return this.org.updateDepot(id, dto, u); }

  // Distributors
  @Get('distributors') @RequirePermissions('org.view')
  listDistributors(@Query() q: DistributorQuery, @CurrentUser() u: AuthUser) { return this.org.listDistributors(q, u); }
  @Get('distributors/:id') @RequirePermissions('org.view')
  getDistributor(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.org.getDistributor(id, u); }
  @Post('distributors') @RequirePermissions('org.manage')
  createDistributor(@Body() dto: DistributorDto, @CurrentUser() u: AuthUser) { return this.org.createDistributor(dto, u); }
  @Patch('distributors/:id') @RequirePermissions('org.manage')
  updateDistributor(@Param('id', UUID) id: string, @Body() dto: UpdateDistributorDto, @CurrentUser() u: AuthUser) {
    return this.org.updateDistributor(id, dto, u);
  }
  /** The distributor's own settings (order-booking invoice timing). */
  @Patch('distributors/:id/settings') @RequirePermissions('distributor.settings', 'org.manage')
  async distributorSettings(@Param('id', UUID) id: string, @Body() dto: DistributorSettingsDto, @CurrentUser() u: AuthUser) {
    await this.scope.assertDistributor(u, id);
    return this.org.updateDistributor(id, { invoiceTiming: dto.invoiceTiming }, u);
  }

  @Post('distributors/:id/opening-balance') @RequirePermissions('ledger.opening')
  async distributorOpening(@Param('id', UUID) id: string, @Body() dto: OpeningBalanceDto, @CurrentUser() u: AuthUser) {
    await this.scope.assertDistributor(u, id);
    await this.ledger.postOpening('distributor', id, toPaisa(dto.amount), dto.asOf, u);
    return this.ledger.statement('distributor', id);
  }
  @Get('distributors/:id/ledger') @RequirePermissions('ledger.view')
  async distributorLedger(@Param('id', UUID) id: string, @Query() q: StatementQuery, @CurrentUser() u: AuthUser) {
    await this.scope.assertDistributor(u, id);
    return this.ledger.statement('distributor', id, q.from, q.to);
  }

  // Routes
  @Get('distributors/:id/routes') @RequirePermissions('org.view', 'shops.view')
  listRoutes(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.org.listRoutes(id, u); }
  @Post('distributors/:id/routes') @RequirePermissions('routes.manage')
  createRoute(@Param('id', UUID) id: string, @Body() dto: RouteDto, @CurrentUser() u: AuthUser) { return this.org.createRoute(id, dto, u); }
  @Patch('routes/:id') @RequirePermissions('routes.manage')
  updateRoute(@Param('id', UUID) id: string, @Body() dto: UpdateRouteDto, @CurrentUser() u: AuthUser) { return this.org.updateRoute(id, dto, u); }

  // Shops
  @Get('shops') @RequirePermissions('shops.view')
  listShops(@Query() q: ShopQuery, @CurrentUser() u: AuthUser) { return this.org.listShops(q, u); }
  @Get('shops/:id') @RequirePermissions('shops.view')
  getShop(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.org.getShop(id, u); }
  @Post('shops') @RequirePermissions('shops.manage')
  createShop(@Body() dto: ShopDto, @CurrentUser() u: AuthUser) { return this.org.createShop(dto, u); }
  @Patch('shops/:id') @RequirePermissions('shops.manage')
  updateShop(@Param('id', UUID) id: string, @Body() dto: UpdateShopDto, @CurrentUser() u: AuthUser) { return this.org.updateShop(id, dto, u); }
  @Get('shops/:id/ledger') @RequirePermissions('ledger.view', 'shops.view')
  async shopLedger(@Param('id', UUID) id: string, @Query() q: StatementQuery, @CurrentUser() u: AuthUser) {
    await this.org.getShop(id, u);
    return this.ledger.statement('shop', id, q.from, q.to);
  }
}
