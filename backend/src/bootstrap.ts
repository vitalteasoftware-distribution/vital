import { INestApplication, ValidationPipe } from '@nestjs/common';

/** Shared app setup for main.ts and the tests. */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableCors({ origin: true, credentials: false });
  app.enableShutdownHooks();
  return app;
}
