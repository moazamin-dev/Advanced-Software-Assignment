import 'reflect-metadata';
import { SELF_DECLARED_DEPS_METADATA } from '@nestjs/common/constants';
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
import { PaymentsModule } from './payments.module';
import { BillingQuoteGate } from './integration/billing-quote.gate';
import { FraudCheckGate } from '../fraud/fraud-check.gate';
import { TypeOrmIdempotencyGate } from './persistence/typeorm-idempotency.gate';
import { TypeOrmPaymentStore } from './persistence/typeorm-payment.store';
import { LedgerWalletGate } from '../ledger/ledger-wallet.gate';
import { TypeOrmAuditGate } from '../audit/typeorm-audit.gate';
import { AdapterBillerPaymentGateway } from './integration/adapter-biller-payment.gateway';
import { TypeOrmRequeryGate } from './persistence/typeorm-requery.gate';
import { TypeOrmNotificationGate } from '../notifications/typeorm-notification.gate';

interface ProviderMetadata {
  provide?: unknown;
  useExisting?: unknown;
}

describe('PaymentsModule dependency injection', () => {
  it('maps every PaymentOrchestrator constructor parameter to a concrete module provider', () => {
    const expected: Array<[symbol, unknown]> = [
      [PAYMENT_QUOTE_GATE, BillingQuoteGate],
      [PAYMENT_FRAUD_GATE, FraudCheckGate],
      [PAYMENT_IDEMPOTENCY_GATE, TypeOrmIdempotencyGate],
      [PAYMENT_STORE, TypeOrmPaymentStore],
      [PAYMENT_WALLET_GATE, LedgerWalletGate],
      [PAYMENT_AUDIT_GATE, TypeOrmAuditGate],
      [PAYMENT_BILLER_GATEWAY, AdapterBillerPaymentGateway],
      [PAYMENT_REQUERY_GATE, TypeOrmRequeryGate],
      [PAYMENT_NOTIFICATION_GATE, TypeOrmNotificationGate],
    ];

    const deps = Reflect.getMetadata(
      SELF_DECLARED_DEPS_METADATA,
      PaymentOrchestrator,
    ) as Array<{ index: number; param: unknown }>;
    expect(deps).toHaveLength(9);
    const injectedTokens = deps
      .sort((a, b) => a.index - b.index)
      .map((dep) => dep.param);
    expect(injectedTokens).toEqual(expected.map(([token]) => token));

    const providers = Reflect.getMetadata('providers', PaymentsModule) as Array<
      ProviderMetadata | (new (...args: never[]) => unknown)
    >;
    for (const [token, concrete] of expected) {
      const provider = providers.find(
        (candidate): candidate is ProviderMetadata =>
          typeof candidate === 'object' && candidate !== null && candidate.provide === token,
      );
      expect(provider?.useExisting).toBe(concrete);
    }
  });
});
