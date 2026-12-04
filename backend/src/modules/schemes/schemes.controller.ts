import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { SchemeDto, SchemeQuery, SchemesService, UpdateSchemeDto } from './schemes.service';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

@Controller('schemes')
export class SchemesController {
  constructor(private readonly schemes: SchemesService) {}

  @Get() @RequirePermissions('products.view')
  list(@Query() q: SchemeQuery) { return this.schemes.list(q); }
  @Post() @RequirePermissions('schemes.manage')
  create(@Body() dto: SchemeDto, @CurrentUser() u: AuthUser) { return this.schemes.create(dto, u); }
  @Patch(':id') @RequirePermissions('schemes.manage')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateSchemeDto, @CurrentUser() u: AuthUser) { return this.schemes.update(id, dto, u); }
}
