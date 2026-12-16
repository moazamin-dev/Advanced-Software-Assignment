import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { AccountEntity } from '../modules/accounts/entities/account.entity';
import { BillerEntity } from '../modules/billing/entities/biller.entity';
import { BillerInputFieldEntity } from '../modules/billing/entities/biller-input-field.entity';
import { PromotionEntity } from '../modules/billing/entities/promotion.entity';
import { BillQuoteEntity } from '../modules/billing/entities/bill-quote.entity';
import { WalletEntity } from '../modules/wallets/entities/wallet.entity';
import { LedgerEntryEntity } from '../modules/ledger/entities/ledger-entry.entity';
import { PaymentEntity } from '../modules/payments/entities/payment.entity';
import { PaymentTransitionEntity } from '../modules/payments/entities/payment-transition.entity';
import { IdempotencyKeyEntity } from '../modules/payments/entities/idempotency-key.entity';
import { RequeryScheduleEntity } from '../modules/payments/entities/requery-schedule.entity';
import { BillerCallbackEntity } from '../modules/payments/entities/biller-callback.entity';
import { AuditLogEntity } from '../modules/audit/entities/audit-log.entity';
import { InitBillingSchema1710000000000 } from './migrations/1710000000000-InitBillingSchema';
import { AddPaymentSchema1710000001000 } from './migrations/1710000001000-AddPaymentSchema';

dotenv.config();

export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USER ?? 'paylink',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'paylink',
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
  migrations: [InitBillingSchema1710000000000, AddPaymentSchema1710000001000],
  synchronize: false,
});
