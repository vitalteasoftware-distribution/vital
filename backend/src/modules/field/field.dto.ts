import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested,
} from 'class-validator';
import { PageQuery } from '../../common/pagination';

export class SyncEventDto {
  /** Made on the phone; the same id sent again is not stored twice. */
  @IsUUID() id: string;
  @IsIn(['visit', 'bill', 'delivery', 'receipt', 'return', 'shop']) type: 'visit' | 'bill' | 'delivery' | 'receipt' | 'return' | 'shop';
  @IsObject() payload: Record<string, any>;
}

export class PushDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SyncEventDto) events: SyncEventDto[];
}

export class StartDayDto {
  @IsOptional() @IsString() @MaxLength(250) remarks?: string;
}

export class LoadLineDto {
  @IsUUID() productId: string;
  @IsInt() @Min(0) qtyOuter: number;
  @IsOptional() @IsInt() @Min(0) qtyInner?: number;
}

export class CreateLoadDto {
  @IsUUID() salesmanUserId: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => LoadLineDto) lines: LoadLineDto[];
}

export class CountedLineDto {
  @IsUUID() productId: string;
  /** Packs/sachets counted back from the vehicle. */
  @IsInt() @Min(0) qtyInner: number;
}

export class SettleDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => CountedLineDto) counted: CountedLineDto[];
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) cashReceived: number;
  @IsOptional() @IsString() @MaxLength(250) remarks?: string;
}

export class DayQuery {
  @IsOptional() @IsDateString() date?: string;
}

export class DecideDto {
  @IsOptional() @IsString() @MaxLength(250) reason?: string;
}

export class RuleDto {
  /** Omit for the whole zone. */
  @IsOptional() @IsUUID() soUserId?: string;
  @IsBoolean() confirmationRequired: boolean;
}

export class BillQuery extends PageQuery {
  @IsOptional() @IsUUID() distributorId?: string;
  @IsOptional() @IsUUID() salesmanUserId?: string;
  @IsOptional() @IsUUID() shopId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(['van_sale', 'booking']) kind?: string;
}

export class DiscountQuery {
  @IsOptional() @IsIn(['pending', 'confirmed', 'rejected', 'applied']) status?: string;
}
