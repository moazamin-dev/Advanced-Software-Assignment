import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DataSourceOptions } from 'typeorm';
import { AppConfig } from '../config/configuration';
import { AccountEntity } from '../modules/accounts/entities/account.entity';
import { AuditLogEntity } from '../modules/audit/entities/audit-log.entity';
import { AuthCredentialEntity } from '../modules/auth/entities/auth-credential.entity';
import { OtpChallengeEntity } from '../modules/auth/entities/otp-challenge.entity';
import { RefreshTokenEntity } from '../modules/auth/entities/refresh-token.entity';
import { IdempotencyKeyEntity } from '../modules/idempotency/entities/idempotency-key.entity';
import { LedgerEntryEntity } from '../modules/ledger/entities/ledger-entry.entity';
import { WalletEntity } from '../modules/wallets/entities/wallet.entity';

export const DATABASE_ENTITIES = [
  AccountEntity,
  WalletEntity,
  LedgerEntryEntity,
  AuditLogEntity,
  OtpChallengeEntity,
  AuthCredentialEntity,
  RefreshTokenEntity,
  IdempotencyKeyEntity,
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
    migrations: [__dirname + '/migrations/*{.ts,.js}'],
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
