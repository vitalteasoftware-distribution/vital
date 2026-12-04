import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator';

export class ProductionInLine {
  @IsUUID() productId: string;
  @IsString() @IsNotEmpty() @MaxLength(40) batchNo: string;
  @IsDateString() expiryDate: string;
  @IsOptional() @IsDateString() mfgDate?: string;
  @IsInt() @Min(1) qtyOuter: number;
}

export class ProductionInDto {
  @IsUUID() depotId: string;
  @IsOptional() @IsDateString() docDate?: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ProductionInLine) lines: ProductionInLine[];
}

export class AdjustmentLine {
  @IsUUID() productId: string;
  @IsUUID() batchId: string;
  /** For "count": signed (+ found, - missing). For damage/write_off: positive. */
  @IsOptional() @IsInt() qtyOuter?: number;
  @IsOptional() @IsInt() qtyInner?: number;
}

export class AdjustmentDto {
  @IsUUID() depotId: string;
  @IsIn(['count', 'damage', 'write_off']) type: 'count' | 'damage' | 'write_off';
  @IsString() @MaxLength(250) reason: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => AdjustmentLine) lines: AdjustmentLine[];
}

export class CountLine {
  @IsUUID() productId: string;
  @IsInt() @Min(0) qtyOuter: number;
  @IsInt() @Min(0) qtyInner: number;
}

/** Physical count of a distributor's saleable stock; the system is corrected to match. */
export class DistributorCountDto {
  @IsUUID() distributorId: string;
  @IsOptional() @IsString() @MaxLength(250) note?: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CountLine) lines: CountLine[];
}

export class StockQuery {
  @IsOptional() @IsIn(['depot', 'depot_returns', 'distributor', 'distributor_returns']) kind?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsIn(['true', 'false']) byBatch?: string;
}

export class MovementQuery {
  @IsUUID() locationId: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
