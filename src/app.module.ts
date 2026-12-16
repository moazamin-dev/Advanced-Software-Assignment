import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import appConfig from './config/app.config';
import { envValidationSchema } from './config/env.validation';
import { BillingModule } from './modules/billing/billing.module';
import { AccountEntity } from './modules/accounts/entities/account.entity';
import { BillerEntity } from './modules/billing/entities/biller.entity';
import { BillerInputFieldEntity } from './modules/billing/entities/biller-input-field.entity';
import { PromotionEntity } from './modules/billing/entities/promotion.entity';
import { BillQuoteEntity } from './modules/billing/entities/bill-quote.entity';
import { WalletEntity } from './modules/wallets/entities/wallet.entity';
import { LedgerEntryEntity } from './modules/ledger/entities/ledger-entry.entity';
import { PaymentEntity } from './modules/payments/entities/payment.entity';
import { PaymentTransitionEntity } from './modules/payments/entities/payment-transition.entity';
import { IdempotencyKeyEntity } from './modules/payments/entities/idempotency-key.entity';
import { RequeryScheduleEntity } from './modules/payments/entities/requery-schedule.entity';
import { BillerCallbackEntity } from './modules/payments/entities/biller-callback.entity';
import { AuditLogEntity } from './modules/audit/entities/audit-log.entity';
import { PaymentsModule } from './modules/payments/payments.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      validationSchema: envValidationSchema,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('database.host'),
        port: config.get<number>('database.port'),
        username: config.get<string>('database.username'),
        password: config.get<string>('database.password'),
        database: config.get<string>('database.name'),
        entities: [
          AccountEntity,
          BillerEntity,
          BillerInputFieldEntity,
          PromotionEntity,
          BillQuoteEntity,
          WalletEntity,
          LedgerEntryEntity,
          PaymentEntity,
          PaymentTransitionEntity,
          IdempotencyKeyEntity,
          RequeryScheduleEntity,
          BillerCallbackEntity,
          AuditLogEntity,
        ],
        synchronize: false,
      }),
    }),
    BillingModule,
    PaymentsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

