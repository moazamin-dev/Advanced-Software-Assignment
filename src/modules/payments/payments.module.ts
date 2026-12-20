import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PAYMENT_STATUS_PORT } from '../../common/contracts/tokens';
import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';
import { BillingModule } from '../billing/billing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SystemConfigModule } from '../system-config/system-config.module';
import { BillerEntity } from '../billing/entities/biller.entity';
import { BillQuoteEntity } from '../billing/entities/bill-quote.entity';
import { AccountEntity } from '../accounts/entities/account.entity';
import { AuditRepository } from '../audit/audit.repository';
import { TypeOrmAuditGate } from '../audit/typeorm-audit.gate';
import { LedgerRepository } from '../ledger/ledger.repository';
import { LedgerWalletGate } from '../ledger/ledger-wallet.gate';
import { WalletEntity } from '../wallets/entities/wallet.entity';
import { LedgerEntryEntity } from '../ledger/entities/ledger-entry.entity';
import { AuditLogEntity } from '../audit/entities/audit-log.entity';
import { BillingQuoteGate } from './integration/billing-quote.gate';
import { PaymentRequestContextLoader } from './integration/payment-request-context.loader';
import { FraudCheckGate } from '../fraud/fraud-check.gate';
import { AdapterBillerPaymentGateway } from './integration/adapter-biller-payment.gateway';
import { TypeOrmNotificationGate } from '../notifications/typeorm-notification.gate';
import {
  PAYMENT_AUDIT_GATE,
  PAYMENT_BILLER_GATEWAY,
  PAYMENT_FRAUD_GATE,
  PAYMENT_IDEMPOTENCY_GATE,
  PAYMENT_NOTIFICATION_GATE,
  PAYMENT_QUOTE_GATE,
  PAYMENT_REQUERY_GATE,
  PAYMENT_STORE,
  PAYMENT_WALLET_GATE,
  PaymentOrchestrator,
} from './orchestration/payment-orchestration';
import { BillerCallbackEntity } from './entities/biller-callback.entity';
import { IdempotencyKeyEntity } from './entities/idempotency-key.entity';
import { PaymentEntity } from './entities/payment.entity';
import { PaymentTransitionEntity } from './entities/payment-transition.entity';
import { RequeryScheduleEntity } from './entities/requery-schedule.entity';
import { PaymentUnitOfWork } from './persistence/payment-unit-of-work';
import { TypeOrmIdempotencyGate } from './persistence/typeorm-idempotency.gate';
import { TypeOrmPaymentStore } from './persistence/typeorm-payment.store';
import { TypeOrmPaymentStatusRepository } from './persistence/typeorm-payment-status.repository';
import { TypeOrmRequeryGate } from './persistence/typeorm-requery.gate';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [
    BillingModule,
    NotificationsModule,
    SystemConfigModule,
    TypeOrmModule.forFeature([
      AccountEntity,
      BillerEntity,
      BillQuoteEntity,
      WalletEntity,
      LedgerEntryEntity,
      AuditLogEntity,
      PaymentEntity,
      PaymentTransitionEntity,
      IdempotencyKeyEntity,
      RequeryScheduleEntity,
      BillerCallbackEntity,
    ]),
  ],
  controllers: [PaymentsController],
  providers: [
    BillerAdapterFactory,
    PaymentUnitOfWork,
    LedgerRepository,
    AuditRepository,
    BillingQuoteGate,
    FraudCheckGate,
    TypeOrmIdempotencyGate,
    TypeOrmPaymentStore,
    LedgerWalletGate,
    TypeOrmAuditGate,
    AdapterBillerPaymentGateway,
    TypeOrmRequeryGate,
    { provide: PAYMENT_QUOTE_GATE, useExisting: BillingQuoteGate },
    { provide: PAYMENT_FRAUD_GATE, useExisting: FraudCheckGate },
    { provide: PAYMENT_IDEMPOTENCY_GATE, useExisting: TypeOrmIdempotencyGate },
    { provide: PAYMENT_STORE, useExisting: TypeOrmPaymentStore },
    { provide: PAYMENT_WALLET_GATE, useExisting: LedgerWalletGate },
    { provide: PAYMENT_AUDIT_GATE, useExisting: TypeOrmAuditGate },
    { provide: PAYMENT_BILLER_GATEWAY, useExisting: AdapterBillerPaymentGateway },
    { provide: PAYMENT_REQUERY_GATE, useExisting: TypeOrmRequeryGate },
    { provide: PAYMENT_NOTIFICATION_GATE, useExisting: TypeOrmNotificationGate },
    PaymentOrchestrator,
    PaymentRequestContextLoader,
    PaymentsService,
    TypeOrmPaymentStatusRepository,
    { provide: PAYMENT_STATUS_PORT, useExisting: TypeOrmPaymentStatusRepository },
  ],
  exports: [PaymentsService, PAYMENT_STATUS_PORT],
})
export class PaymentsModule {}
