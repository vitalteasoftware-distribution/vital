import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';
import { PageQuery } from '../../common/pagination';

export class OrderLineDto {
  @IsUUID() productId: string;
  @IsInt() @Min(1) qtyOuter: number;
}

export class CreateOrderDto {
  @IsUUID() distributorId: string;
  /** Defaults to the distributor's supplying depot. */
  @IsOptional() @IsUUID() depotId?: string;
  @IsOptional() @IsDateString() orderDate?: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => OrderLineDto) lines: OrderLineDto[];
  /** Submit straight away instead of saving a draft. */
  @IsOptional() @IsBoolean() submit?: boolean;
}

export class UpdateOrderDto {
  @IsOptional() @IsUUID() depotId?: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => OrderLineDto) lines?: OrderLineDto[];
}

export class OrderQuery extends PageQuery {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsUUID() distributorId?: string;
  @IsOptional() @IsUUID() depotId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class ReasonDto {
  @IsString() @MaxLength(250) reason: string;
}

export class DispatchLineDto {
  @IsUUID() orderLineId: string;
  @IsInt() @Min(0) qtyOuter: number;
}

export class CreateDispatchDto {
  /** Omit to dispatch everything remaining. */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => DispatchLineDto) lines?: DispatchLineDto[];
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(60) driverName?: string;
  @IsOptional() @IsDateString() dispatchDate?: string;
}

export class ReceiveLineDto {
  @IsUUID() lineId: string;
  @IsInt() @Min(0) qtyReceived: number;
}

export class ReceiveDispatchDto {
  /** Omit to confirm everything arrived. Quantities in cartons/bags. */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ReceiveLineDto) lines?: ReceiveLineDto[];
  @IsOptional() @IsString() @MaxLength(250) note?: string;
}

export class DispatchQuery extends PageQuery {
  @IsOptional() @IsIn(['dispatched', 'received', 'received_short']) status?: string;
  @IsOptional() @IsUUID() distributorId?: string;
  @IsOptional() @IsUUID() depotId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
