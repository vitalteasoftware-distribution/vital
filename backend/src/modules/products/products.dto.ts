import { IsBoolean, IsDateString, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Matches, MaxLength, Min } from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';
import { PageQuery } from '../../common/pagination';

export class ProductDto {
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_\-]{0,29}$/) code: string;
  @IsString() @IsNotEmpty() @MaxLength(120) nameEn: string;
  @IsOptional() @IsString() @MaxLength(120) nameUr?: string | null;
  @IsIn(['carton', 'bag']) outerUnit: 'carton' | 'bag';
  @IsIn(['pack', 'sachet', 'bundle']) innerUnit: 'pack' | 'sachet' | 'bundle';
  @IsInt() @Min(1) innerPerOuter: number;
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.001) innerWeightG: number;
  @IsOptional() @IsString() @MaxLength(40) barcode?: string | null;
  @IsOptional() @IsInt() sortOrder?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsUUID() imageFileId?: string | null;
}
export class UpdateProductDto extends PartialType(ProductDto) {}

export class ProductQuery extends PageQuery {
  @IsOptional() @IsIn(['true', 'false']) active?: string;
  /** Prices as of this date (default today). */
  @IsOptional() @IsDateString() date?: string;
}

/** All amounts in rupees. */
export class PriceDto {
  @IsDateString() effectiveFrom: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) distributorPrice: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) shopPriceOuter: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) shopPriceInner: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) mrpInner?: number | null;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}
