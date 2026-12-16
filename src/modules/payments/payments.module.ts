import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BillerAdapterFactory } from '../../integrations/billers/biller-adapter.factory';
import { BillingModule } from '../billing/billing.module';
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
import { NoopNotificationGate } from './integration/noop-notification.gate';
import { PaymentOrchestrator } from './orchestration/payment-orchestration';
import { BillerCallbackEntity } from './entities/biller-callback.entity';
import { IdempotencyKeyEntity } from './entities/idempotency-key.entity';
import { PaymentEntity } from './entities/payment.entity';
import { PaymentTransitionEntity } from './entities/payment-transition.entity';
import { RequeryScheduleEntity } from './entities/requery-schedule.entity';
import { PaymentUnitOfWork } from './persistence/payment-unit-of-work';
import { TypeOrmIdempotencyGate } from './persistence/typeorm-idempotency.gate';
import { TypeOrmPaymentStore } from './persistence/typeorm-payment.store';
import { TypeOrmRequeryGate } from './persistence/typeorm-requery.gate';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [
    BillingModule,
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
    NoopNotificationGate,
    PaymentOrchestrator,
    PaymentRequestContextLoader,
    PaymentsService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
