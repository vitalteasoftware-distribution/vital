import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { AppError } from './app-error';
import { Lang, pickLang, translate } from './i18n';

@Catch()
export class AppErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { user?: { language?: Lang } }>();
    const lang = pickLang(req.headers['accept-language'] as string, req.user?.language ?? 'en');

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let params: Record<string, unknown> = {};
    let details: unknown;

    if (exception instanceof AppError) {
      status = exception.getStatus();
      code = exception.code;
      params = exception.params;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse() as { message?: unknown };
      if (status === HttpStatus.BAD_REQUEST) {
        code = 'VALIDATION_FAILED';
        details = Array.isArray(body?.message) ? body.message : undefined;
      } else if (status === HttpStatus.UNAUTHORIZED) code = 'UNAUTHORIZED';
      else if (status === HttpStatus.FORBIDDEN) code = 'FORBIDDEN';
      else if (status === HttpStatus.NOT_FOUND) {
        code = 'NOT_FOUND';
        params = { entity: 'Page' };
      } else if (status === HttpStatus.PAYLOAD_TOO_LARGE) code = 'IMPORT_BAD_FILE';
    } else if (exception instanceof QueryFailedError && (exception as any).code === '23505') {
      status = HttpStatus.CONFLICT;
      code = 'ALREADY_EXISTS';
      params = { entity: 'Record', field: 'code' };
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }

    res.status(status).json({ error: { code, message: translate(code, lang, params), details } });
  }
}
