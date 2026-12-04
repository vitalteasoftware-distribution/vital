import { IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { PartialType, OmitType } from '@nestjs/mapped-types';
import { PageQuery } from '../../common/pagination';

export class CreateUserDto {
  /** Usually the phone number. Lower-case letters, digits, dot, dash, underscore. */
  @Matches(/^[a-zA-Z0-9._\-]{3,40}$/) username: string;
  @IsString() @IsNotEmpty() @MaxLength(100) fullName: string;
  @IsOptional() @IsString() @MaxLength(100) fullNameUr?: string | null;
  @IsOptional() @IsString() @MaxLength(20) phone?: string | null;
  @IsString() @IsNotEmpty() roleCode: string;
  @IsOptional() @IsIn(['en', 'ur']) language?: 'en' | 'ur';
  @IsOptional() @IsUUID() zoneId?: string | null;
  @IsOptional() @IsUUID() depotId?: string | null;
  @IsOptional() @IsUUID() distributorId?: string | null;
  @IsOptional() @IsUUID() supervisorId?: string | null;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string | null;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) discountCapPct?: number | null;
  /** Optional; a temporary password is generated when empty. */
  @IsOptional() @IsString() @MaxLength(100) password?: string;
}

export class UpdateUserDto extends PartialType(OmitType(CreateUserDto, ['username', 'password'] as const)) {}

export class UserQuery extends PageQuery {
  @IsOptional() @IsString() roleCode?: string;
  @IsOptional() @IsUUID() zoneId?: string;
  @IsOptional() @IsUUID() distributorId?: string;
  @IsOptional() @IsIn(['active', 'blocked', 'inactive']) status?: string;
}

export class StatusDto {
  @IsIn(['active', 'blocked', 'inactive']) status: 'active' | 'blocked' | 'inactive';
}
