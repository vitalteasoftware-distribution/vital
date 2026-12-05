import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ENTITIES } from './database/entities';
import { dataSourceOptions } from './database/data-source';
import { AppErrorFilter } from './common/error.filter';
import { AuthGuard } from './modules/auth/auth.guard';
import { AuthService } from './modules/auth/auth.service';
import { AuthController } from './modules/auth/auth.controller';
import { AuditService } from './modules/audit/audit.service';
import { AuditController } from './modules/audit/audit.controller';
import { SettingsService } from './modules/settings/settings.service';
import { SettingsController } from './modules/settings/settings.controller';
import { ScopeService } from './modules/org/scope.service';
import { OrgService } from './modules/org/org.service';
import { OrgController } from './modules/org/org.controller';
import { UsersService } from './modules/users/users.service';
import { UsersController } from './modules/users/users.controller';
import { RbacController } from './modules/rbac/rbac.controller';
import { ProductsService } from './modules/products/products.service';
import { ProductsController } from './modules/products/products.controller';
import { LedgerService } from './modules/ledger/ledger.service';
import { ImportsService } from './modules/imports/imports.service';
import { ImportsController } from './modules/imports/imports.controller';
import { HealthController } from './modules/health/health.controller';
import { StockService } from './modules/stock/stock.service';
import { StockController } from './modules/stock/stock.controller';
import { TransfersService } from './modules/transfers/transfers.service';
import { TransfersController } from './modules/transfers/transfers.controller';
import { SchemesService } from './modules/schemes/schemes.service';
import { SchemesController } from './modules/schemes/schemes.controller';
import { OrdersService } from './modules/orders/orders.service';
import { OrdersController } from './modules/orders/orders.controller';
import { FilesService } from './modules/files/files.service';
import { FilesController } from './modules/files/files.controller';
import { PaymentsService } from './modules/payments/payments.service';
import { PaymentsController } from './modules/payments/payments.controller';
import { ClaimsService } from './modules/claims/claims.service';
import { ClaimsController } from './modules/claims/claims.controller';
import { ReportsService } from './modules/reports/reports.service';
import { ReportsController } from './modules/reports/reports.controller';
import { RoleSeeder } from './database/role-seeder';
import { PlansService } from './modules/plans/plans.service';
import { PlansController } from './modules/plans/plans.controller';
import { FieldService } from './modules/field/field.service';
import { FieldController } from './modules/field/field.controller';

import { CommsController, DailyReportsController, DashboardController, TargetsController, TicketsController } from './modules/control/control.controller';
import { TargetsService } from './modules/control/targets.service';
import { DailyReportsService } from './modules/control/daily-reports.service';
import { CommsService } from './modules/control/comms.service';
import { DashboardService } from './modules/control/dashboard.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({ ...dataSourceOptions(c.get('DATABASE_URL')), migrationsRun: true }),
    }),
    TypeOrmModule.forFeature(ENTITIES),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (c: ConfigService) => {
        const secret = c.get<string>('JWT_ACCESS_SECRET');
        if (!secret || (c.get('NODE_ENV') === 'production' && secret.startsWith('change-me')))
          throw new Error('JWT_ACCESS_SECRET must be set to a long random value');
        return { secret, signOptions: { expiresIn: (c.get('ACCESS_TOKEN_TTL') ?? '15m') as any } };
      },
    }),
  ],
  controllers: [
    HealthController, AuthController, UsersController, RbacController, OrgController,
    ProductsController, SettingsController, AuditController, ImportsController,
    StockController, TransfersController, SchemesController, OrdersController, FilesController, PaymentsController, ClaimsController, ReportsController, PlansController, FieldController,
    TargetsController, DailyReportsController, TicketsController, CommsController, DashboardController,
  ],
  providers: [
    AuthService, AuditService, SettingsService, ScopeService, OrgService, UsersService, ProductsService, LedgerService, ImportsService,
    StockService, TransfersService, SchemesService, OrdersService, FilesService, PaymentsService, ClaimsService, ReportsService, RoleSeeder, PlansService, FieldService,
    TargetsService, DailyReportsService, CommsService, DashboardService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AppErrorFilter },
  ],
})
export class AppModule {}
