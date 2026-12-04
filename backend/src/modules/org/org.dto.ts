import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsLatitude, IsLongitude, IsNotEmpty, IsNumber,
  IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PageQuery } from '../../common/pagination';

const CODE = /^[A-Za-z0-9][A-Za-z0-9_\-]{0,29}$/;

export class ZoneDto {
  @Matches(CODE) code: string;
  @IsString() @IsNotEmpty() @MaxLength(100) nameEn: string;
  @IsOptional() @IsString() @MaxLength(100) nameUr?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class UpdateZoneDto extends PartialType(ZoneDto) {}

export class DepotDto {
  @Matches(CODE) code: string;
  @IsString() @IsNotEmpty() @MaxLength(100) nameEn: string;
  @IsOptional() @IsString() @MaxLength(100) nameUr?: string | null;
  @IsOptional() @IsBoolean() isCentral?: boolean;
  @IsOptional() @IsString() @MaxLength(250) address?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class UpdateDepotDto extends PartialType(DepotDto) {}

export class DistributorDto {
  @Matches(CODE) code: string;
  @IsString() @IsNotEmpty() @MaxLength(150) businessName: string;
  @IsOptional() @IsString() @MaxLength(150) businessNameUr?: string | null;
  @IsOptional() @IsString() @MaxLength(100) ownerName?: string | null;
  @IsOptional() @Matches(/^\d{5}-?\d{7}-?\d$/) cnic?: string | null;
  @IsOptional() @IsString() @MaxLength(20) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(20) phone2?: string | null;
  @IsOptional() @IsString() @MaxLength(250) address?: string | null;
  @IsOptional() @IsLatitude() lat?: number | null;
  @IsOptional() @IsLongitude() lng?: number | null;
  @IsUUID() zoneId: string;
  @IsOptional() @IsUUID() soUserId?: string | null;
  @IsUUID() depotId: string;
  @IsOptional() @IsIn(['advance', 'credit']) paymentTerms?: 'advance' | 'credit';
  @IsOptional() @IsIn(['off', 'warning', 'block']) creditMode?: 'off' | 'warning' | 'block';
  /** Rupees. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) creditLimit?: number;
  @IsOptional() @IsInt() @Min(0) @Max(365) creditDays?: number | null;
  @IsOptional() @IsIn(['booking', 'delivery']) invoiceTiming?: 'booking' | 'delivery';
  @IsOptional() @IsIn(['active', 'inactive', 'closed']) status?: 'active' | 'inactive' | 'closed';
}
export class UpdateDistributorDto extends PartialType(DistributorDto) {}

export class DistributorQuery extends PageQuery {
  @IsOptional() @IsUUID() zoneId?: string;
  @IsOptional() @IsUUID() soUserId?: string;
  @IsOptional() @IsUUID() depotId?: string;
  @IsOptional() @IsIn(['active', 'inactive', 'closed']) status?: string;
}

export class OpeningBalanceDto {
  /** Rupees; positive = owes the company, negative = advance. */
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) amount: number;
  @IsDateString() asOf: string;
}

export class RouteDto {
  @Matches(CODE) code: string;
  @IsString() @IsNotEmpty() @MaxLength(100) nameEn: string;
  @IsOptional() @IsString() @MaxLength(100) nameUr?: string | null;
  @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) weekdays: number[];
  @IsOptional() @IsUUID() salesmanUserId?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class UpdateRouteDto extends PartialType(RouteDto) {}

export class ShopDto {
  @IsOptional() @Matches(CODE) code?: string;
  @IsUUID() distributorId: string;
  @IsOptional() @IsUUID() routeId?: string | null;
  @IsOptional() @IsInt() @Min(0) visitOrder?: number;
  @IsString() @IsNotEmpty() @MaxLength(150) shopName: string;
  @IsOptional() @IsString() @MaxLength(150) shopNameUr?: string | null;
  @IsOptional() @IsString() @MaxLength(100) ownerName?: string | null;
  @IsOptional() @IsString() @MaxLength(20) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(20) whatsapp?: string | null;
  @IsOptional() @IsString() @MaxLength(250) address?: string | null;
  @IsOptional() @IsLatitude() lat?: number | null;
  @IsOptional() @IsLongitude() lng?: number | null;
  @IsOptional() @IsIn(['wholesale', 'retail', 'hotel', 'other']) category?: 'wholesale' | 'retail' | 'hotel' | 'other';
  @IsOptional() @IsIn(['off', 'warning', 'block']) creditMode?: 'off' | 'warning' | 'block';
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) creditLimit?: number;
  @IsOptional() @IsIn(['paper', 'whatsapp', 'both']) receiptPref?: 'paper' | 'whatsapp' | 'both';
  @IsOptional() @IsIn(['active', 'pending', 'inactive']) status?: 'active' | 'pending' | 'inactive';
}
export class UpdateShopDto extends PartialType(ShopDto) {}

export class ShopQuery extends PageQuery {
  @IsOptional() @IsUUID() distributorId?: string;
  @IsOptional() @IsUUID() routeId?: string;
  @IsOptional() @IsIn(['active', 'pending', 'inactive']) status?: string;
}

export class StatementQuery {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
