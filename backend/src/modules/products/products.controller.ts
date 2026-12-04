import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ProductsService } from './products.service';
import { PriceDto, ProductDto, ProductQuery, UpdateProductDto } from './products.dto';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

const UUID = new ParseUUIDPipe();

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get() @RequirePermissions('products.view')
  list(@Query() q: ProductQuery) { return this.products.list(q); }

  @Get(':id') @RequirePermissions('products.view')
  get(@Param('id', UUID) id: string) { return this.products.get(id); }

  @Post() @RequirePermissions('products.manage')
  create(@Body() dto: ProductDto, @CurrentUser() u: AuthUser) { return this.products.create(dto, u); }

  @Patch(':id') @RequirePermissions('products.manage')
  update(@Param('id', UUID) id: string, @Body() dto: UpdateProductDto, @CurrentUser() u: AuthUser) { return this.products.update(id, dto, u); }

  @Get(':id/prices') @RequirePermissions('products.view')
  history(@Param('id', UUID) id: string) { return this.products.priceHistory(id); }

  @Post(':id/prices') @RequirePermissions('prices.manage')
  setPrice(@Param('id', UUID) id: string, @Body() dto: PriceDto, @CurrentUser() u: AuthUser) { return this.products.setPrice(id, dto, u); }
}
