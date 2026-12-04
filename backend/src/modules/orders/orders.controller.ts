import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateDispatchDto, CreateOrderDto, DispatchQuery, OrderQuery, ReasonDto, ReceiveDispatchDto, UpdateOrderDto } from './orders.dto';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';

const UUID = new ParseUUIDPipe();

@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('orders') @RequirePermissions('orders.view')
  list(@Query() q: OrderQuery, @CurrentUser() u: AuthUser) { return this.orders.list(q, u); }
  @Post('orders/preview') @HttpCode(200) @RequirePermissions('orders.create')
  preview(@Body() dto: CreateOrderDto, @CurrentUser() u: AuthUser) { return this.orders.preview(dto, u); }
  @Get('orders/:id') @RequirePermissions('orders.view')
  get(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.orders.get(id, u); }
  @Post('orders') @RequirePermissions('orders.create')
  create(@Body() dto: CreateOrderDto, @CurrentUser() u: AuthUser) { return this.orders.create(dto, u); }
  @Patch('orders/:id') @RequirePermissions('orders.create')
  update(@Param('id', UUID) id: string, @Body() dto: UpdateOrderDto, @CurrentUser() u: AuthUser) { return this.orders.update(id, dto, u); }
  @Post('orders/:id/submit') @HttpCode(200) @RequirePermissions('orders.create')
  submit(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.orders.submit(id, u); }
  @Post('orders/:id/approve') @HttpCode(200) @RequirePermissions('orders.approve')
  approve(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.orders.approve(id, u); }
  @Post('orders/:id/cancel') @HttpCode(200) @RequirePermissions('orders.approve')
  cancel(@Param('id', UUID) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) { return this.orders.cancel(id, dto.reason, u); }
  @Post('orders/:id/dispatch') @RequirePermissions('dispatch.manage')
  dispatch(@Param('id', UUID) id: string, @Body() dto: CreateDispatchDto, @CurrentUser() u: AuthUser) { return this.orders.dispatch(id, dto, u); }

  @Get('dispatches') @RequirePermissions('orders.view')
  dispatches(@Query() q: DispatchQuery, @CurrentUser() u: AuthUser) { return this.orders.listDispatches(q, u); }
  @Get('dispatches/:id') @RequirePermissions('orders.view')
  getDispatch(@Param('id', UUID) id: string, @CurrentUser() u: AuthUser) { return this.orders.getDispatch(id, u); }
  @Post('dispatches/:id/receive') @HttpCode(200) @RequirePermissions('dispatch.receive')
  receive(@Param('id', UUID) id: string, @Body() dto: ReceiveDispatchDto, @CurrentUser() u: AuthUser) { return this.orders.receive(id, dto, u); }
}
