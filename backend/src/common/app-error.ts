import { HttpException, HttpStatus } from '@nestjs/common';

/** A business error with a stable code; the filter turns it into a bilingual JSON response. */
export class AppError extends HttpException {
  constructor(
    public readonly code: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly params: Record<string, unknown> = {},
    public readonly details?: unknown,
  ) {
    super(code, status);
  }

  static notFound(entity: string) {
    return new AppError('NOT_FOUND', HttpStatus.NOT_FOUND, { entity });
  }
  static exists(entity: string, field: string) {
    return new AppError('ALREADY_EXISTS', HttpStatus.CONFLICT, { entity, field });
  }
  static forbidden() {
    return new AppError('FORBIDDEN', HttpStatus.FORBIDDEN);
  }
  static outOfScope() {
    return new AppError('OUT_OF_SCOPE', HttpStatus.FORBIDDEN);
  }
  static hierarchy(detail: string) {
    return new AppError('HIERARCHY_INVALID', HttpStatus.UNPROCESSABLE_ENTITY, { detail });
  }
}
