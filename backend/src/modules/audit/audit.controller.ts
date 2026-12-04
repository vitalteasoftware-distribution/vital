import { Controller, Get, Query } from '@nestjs/common';
import { IsDateString, IsOptional, IsString, IsUUID } from 'class-validator';
import { AuditService } from './audit.service';
import { RequirePermissions } from '../../common/auth-user';
import { PageQuery } from '../../common/pagination';

class AuditQuery extends PageQuery {
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsString() entity?: string;
  @IsOptional() @IsString() entityId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.view')
  list(@Query() q: AuditQuery) {
    return this.audit.list(q);
  }
}
