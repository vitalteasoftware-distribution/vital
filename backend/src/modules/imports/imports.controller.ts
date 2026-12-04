import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { IsDateString, IsOptional } from 'class-validator';
import { ImportsService } from './imports.service';
import { ImportType } from './import-job.entity';
import { IMPORT_SPECS } from './import-specs';
import { AuthUser, CurrentUser, RequirePermissions } from '../../common/auth-user';
import { AppError } from '../../common/app-error';
import { PageQuery } from '../../common/pagination';

class UploadDto {
  @IsOptional() @IsDateString() cutoffDate?: string;
}

const MAX_MB = Number(process.env.UPLOAD_MAX_MB ?? 10);

const checkType = (t: string): ImportType => {
  if (!(t in IMPORT_SPECS)) throw AppError.notFound('import');
  return t as ImportType;
};

@Controller('imports')
@RequirePermissions('imports.run')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get('types')
  types() {
    return Object.entries(IMPORT_SPECS).map(([type, s]) => ({ type, title: s.title, needsCutoff: s.needsCutoff, columns: s.columns }));
  }

  @Get('templates/:type')
  async template(@Param('type') type: string, @Res() res: Response) {
    const buf = await this.imports.template(checkType(type));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="vital-tea-${type}-template.xlsx"`);
    res.send(buf);
  }

  @Get()
  list(@Query() q: PageQuery) {
    return this.imports.list(q);
  }

  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.imports.get(id);
  }

  @Post(':type')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_MB * 1024 * 1024 } }))
  upload(@Param('type') type: string, @UploadedFile() file: Express.Multer.File, @Body() dto: UploadDto, @CurrentUser() u: AuthUser) {
    if (!file) throw new AppError('IMPORT_BAD_FILE', 422);
    return this.imports.upload(checkType(type), file, dto.cutoffDate, u);
  }

  @Post(':id/commit')
  @HttpCode(200)
  commit(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() u: AuthUser) {
    return this.imports.commit(id, u);
  }
}
