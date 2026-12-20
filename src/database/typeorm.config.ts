import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSourceOptions } from 'typeorm';
import { AppConfig } from '../config/configuration';
import { AccountEntity } from '../modules/accounts/entities/account.entity';
import { VerificationRequestEntity } from '../modules/accounts/entities/verification-request.entity';
import { AuditLogEntity } from '../modules/audit/entities/audit-log.entity';
import { AuthCredentialEntity } from '../modules/auth/entities/auth-credential.entity';
import { RefreshTokenEntity } from '../modules/auth/entities/refresh-token.entity';
import { BillerInputFieldEntity } from '../modules/catalog/entities/biller-input-field.entity';
import { BillerServiceEntity } from '../modules/catalog/entities/biller-service.entity';
import { BillerEntity } from '../modules/catalog/entities/biller.entity';
import { PromotionEntity } from '../modules/catalog/entities/promotion.entity';
import { IdempotencyKeyEntity } from '../modules/idempotency/entities/idempotency-key.entity';
import { LedgerEntryEntity } from '../modules/ledger/entities/ledger-entry.entity';
import { BillQuoteEntity } from '../modules/billing/entities/bill-quote.entity';
import { BillerCallbackEntity } from '../modules/payments/entities/biller-callback.entity';
import { PaymentEntity } from '../modules/payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../modules/payments/entities/payment-transition.entity';
import { RequeryScheduleEntity } from '../modules/payments/entities/requery-schedule.entity';
import { SystemConfigurationEntity } from '../modules/system-config/entities/system-configuration.entity';
import { WalletEntity } from '../modules/wallets/entities/wallet.entity';
import { SettlementFileEntity } from '../modules/reconciliation/entities/settlement-file.entity';
import { ReconciliationDiscrepancyEntity } from '../modules/reconciliation/entities/reconciliation-discrepancy.entity';
import { NotificationEntity } from '../modules/notifications/entities/notification.entity';

export const DATABASE_ENTITIES = [
  AccountEntity,
  VerificationRequestEntity,
  WalletEntity,
  LedgerEntryEntity,
  AuditLogEntity,
  AuthCredentialEntity,
  RefreshTokenEntity,
  IdempotencyKeyEntity,
  BillerEntity,
  BillerServiceEntity,
  BillerInputFieldEntity,
  PromotionEntity,
  SystemConfigurationEntity,
  BillQuoteEntity,
  PaymentEntity,
  PaymentTransitionEntity,
  RequeryScheduleEntity,
  BillerCallbackEntity,
  NotificationEntity,
  SettlementFileEntity,
  ReconciliationDiscrepancyEntity,
];

export function buildDataSourceOptions(config: AppConfig): DataSourceOptions {
  return {
    type: 'postgres',
    host: config.db.host,
    port: config.db.port,
    username: config.db.user,
    password: config.db.password,
    database: config.db.name,
    ssl: config.db.ssl ? { rejectUnauthorized: false } : false,
    extra: {
      max: config.db.poolMax,
    },
    entities: DATABASE_ENTITIES,
    migrations: [__dirname + '/migrations/[0-9]*{.ts,.js}'],
    synchronize: false,
    logging: false,
  };
}

export function buildTypeOrmOptions(config: AppConfig): TypeOrmModuleOptions {
  return {
    ...buildDataSourceOptions(config),
    autoLoadEntities: false,
  };
}
