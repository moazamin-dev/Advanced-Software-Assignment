import { ConfigService } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BillerIntegrationModule } from './biller-integration';
import { HttpExceptionFilter } from './common/errors/http-exception.filter';
import { SerializationInterceptor } from './common/http/serialization.interceptor';
import { configuration } from './config/configuration';
import { validateEnv } from './config/env.validation';
import { DatabaseModule } from './database/database.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BillingModule } from './modules/billing/billing.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { IdempotencyModule } from './modules/idempotency/idempotency.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { SupportModule } from './modules/support/support.module';
import { SystemConfigModule } from './modules/system-config/system-config.module';
import { WalletsModule } from './modules/wallets/wallets.module';
import { RedisModule } from './modules/worker/redis.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { CallbacksModule } from './modules/callbacks/callbacks.module';
import { WorkerModule } from './modules/worker/worker.module';
import { UiModule } from './modules/ui/ui.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validate: validateEnv,
    }),
    RedisModule,
    DatabaseModule,
    AuditModule,
    AccountsModule,
    LedgerModule,
    IdempotencyModule,
    WalletsModule,
    AuthModule,
    CatalogModule,
    SystemConfigModule,
    SupportModule,
    NotificationsModule,
    ReconciliationModule,
    CallbacksModule,
    WorkerModule,
    UiModule,
    BillerIntegrationModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const biller = config.get<{
          requestTimeoutMs: number;
          electroco: { baseUrl: string; hmacSecret: string };
          aquaco: { baseUrl: string };
          topupnet: { baseUrl: string };
          netco: { enabled: boolean };
        }>('billerIntegration');
        return biller
          ? {
              requestTimeoutMs: biller.requestTimeoutMs,
              electroco: biller.electroco,
              aquaco: biller.aquaco,
              topupnet: biller.topupnet,
              netco: biller.netco,
            }
          : {};
      },
    }),
    BillingModule,
    PaymentsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: SerializationInterceptor,
    },
  ],
})
export class AppModule {}
