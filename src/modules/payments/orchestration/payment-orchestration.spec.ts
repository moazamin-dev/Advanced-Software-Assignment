import { Money } from '../../../common/money/money';
import { FraudContext, FraudDecision } from '../../fraud/fraud-check';
import {
  IdempotencyKeyRecord,
  IdempotencyScope,
  buildIdempotencyKeyRecord,
  compositeIdempotencyKey,
  hashRequestPayload,
} from '../idempotency/idempotency';
import { PaymentState } from '../state/payment-state';
import {
  AuditGate,
  BillerPaymentGateway,
  BillerPaymentResult,
  FeeEvaluation,
  FraudGate,
  IdempotencyGate,
  NotificationGate,
  PayBillInput,
  PaymentOrchestrator,
  PaymentRecord,
  PaymentReConfirmationRequiredError,
  PaymentConflictError,
  PaymentStore,
  QuoteForPayment,
  QuoteGate,
  RequeryGate,
  SameBillInProgressError,
  WalletGate,
  buildRequerySchedule,
  calculateCommission,
} from './payment-orchestration';

const now = new Date('2026-12-15T10:00:00Z');
const principal = Money.parse('100.00');
const quotedFee = Money.parse('2.50');
const quotedTotal = Money.parse('102.50');

class FakeQuotes implements QuoteGate {
  quote: QuoteForPayment = {
    quoteId: 'q1',
    billerCode: 'ELECTROCO',
    billerMode: 'LIVE',
    subscriberIdentifier: '12345678',
    principal,
    quotedFee,
    quotedTotal,
    expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
  };
  fee: FeeEvaluation = { fee: quotedFee, total: quotedTotal, changed: false };

  async loadUsable(): Promise<QuoteForPayment> {
    return this.quote;
  }

  async evaluateFee(): Promise<FeeEvaluation> {
    return this.fee;
  }
}

class FakeFraud implements FraudGate {
  decision: FraudDecision = { decision: 'APPROVED' };
  contexts: FraudContext[] = [];

  async evaluate(context: FraudContext): Promise<FraudDecision> {
    this.contexts.push(context);
    return this.decision;
  }
}

class FakeIdempotency implements IdempotencyGate {
  readonly records = new Map<string, IdempotencyKeyRecord>();

  async find(scope: IdempotencyScope): Promise<IdempotencyKeyRecord | null> {
    return this.records.get(compositeIdempotencyKey(scope)) ?? null;
  }

  async reserve(record: IdempotencyKeyRecord): Promise<void> {
    this.records.set(compositeIdempotencyKey(record), record);
  }

  async complete(
    record: IdempotencyKeyRecord,
    status: IdempotencyKeyRecord['status'],
    responseCode: number,
    responseBody: string,
  ): Promise<void> {
    this.records.set(compositeIdempotencyKey(record), {
      ...record,
      status,
      responseCode,
      responseBody,
    });
  }
}

class FakeStore implements PaymentStore {
  readonly payments: PaymentRecord[] = [];
  readonly billerResponses: Array<Parameters<PaymentStore['recordBillerResponse']>[0]> = [];
  sameBill: PaymentRecord[] = [];

  async create(payment: PaymentRecord): Promise<PaymentRecord> {
    this.payments.push(payment);
    return payment;
  }

  async save(payment: PaymentRecord): Promise<void> {
    const index = this.payments.findIndex((p) => p.paymentRef === payment.paymentRef);
    if (index >= 0) this.payments[index] = payment;
    else this.payments.push(payment);
  }

  async findSameBillInProgress(): Promise<PaymentRecord[]> {
    return this.sameBill;
  }

  async recordBillerResponse(input: Parameters<PaymentStore['recordBillerResponse']>[0]): Promise<void> {
    this.billerResponses.push(input);
  }
}

class FakeWallet implements WalletGate {
  holdOk = true;
  holdReason = 'insufficient funds';
  readonly calls: string[] = [];
  readonly credits: Money[] = [];

  async hold(): Promise<{ ok: boolean; reason?: string }> {
    this.calls.push('hold');
    return this.holdOk ? { ok: true } : { ok: false, reason: this.holdReason };
  }

  async capture(): Promise<void> {
    this.calls.push('capture');
  }

  async release(): Promise<void> {
    this.calls.push('release');
  }

  async creditCommission(_input: Parameters<WalletGate['creditCommission']>[0]): Promise<void> {
    void _input;
    this.calls.push('commission');
    this.credits.push(_input.amount);
  }
}

class FakeAudit implements AuditGate {
  readonly records: Array<Parameters<AuditGate['record']>[0]> = [];

  async record(input: Parameters<AuditGate['record']>[0]): Promise<void> {
    this.records.push(input);
  }
}

class FakeBiller implements BillerPaymentGateway {
  result: BillerPaymentResult = { outcome: 'SUCCESS', billerReference: 'ECO-12345678' };
  calls = 0;

  async pay(): Promise<BillerPaymentResult> {
    this.calls += 1;
    return this.result;
  }
}

class FakeRequery implements RequeryGate {
  readonly scheduled: Array<Parameters<RequeryGate['schedule']>[0]> = [];
  readonly cancelled: string[] = [];

  async schedule(input: Parameters<RequeryGate['schedule']>[0]): Promise<void> {
    this.scheduled.push(input);
  }

  async cancel(input: Parameters<RequeryGate['cancel']>[0]): Promise<void> {
    this.cancelled.push(input.paymentRef);
  }
}

class FakeNotifications implements NotificationGate {
  readonly events: Array<Parameters<NotificationGate['enqueue']>[0]> = [];

  async enqueue(input: Parameters<NotificationGate['enqueue']>[0]): Promise<void> {
    this.events.push(input);
  }
}

function harness() {
  const quotes = new FakeQuotes();
  const fraud = new FakeFraud();
  const idempotency = new FakeIdempotency();
  const store = new FakeStore();
  const wallet = new FakeWallet();
  const audit = new FakeAudit();
  const biller = new FakeBiller();
  const requery = new FakeRequery();
  const notifications = new FakeNotifications();
  const orchestrator = new PaymentOrchestrator(
    quotes,
    fraud,
    idempotency,
    store,
    wallet,
    audit,
    biller,
    requery,
    notifications,
  );
  return { orchestrator, quotes, fraud, idempotency, store, wallet, audit, biller, requery, notifications };
}

const requestPayload = { quoteId: 'q1', total: '102.50' };

const payInput = (overrides: Partial<PayBillInput> = {}): PayBillInput => ({
  actorId: 'customer-1',
  customerId: 'customer-1',
  payerId: 'customer-1',
  payerRole: 'CUSTOMER',
  payerWalletId: 'wallet-1',
  quoteId: 'q1',
  idempotencyKey: 'K1',
  requestPayload,
  fraud: {
    customer: { status: 'ACTIVE', blockedUntil: null, verificationLevel: 'BASIC' },
    initiatedRequestsInLast60Seconds: 1,
    dailyConsumedPrincipal: Money.zero(),
  },
  now,
  paymentRef: 'pay-1',
  ...overrides,
});

describe('Payment orchestration (FR-9 / FR-10 / FR-12 / FR-13 / FR-17)', () => {
  it('holds funds, calls the biller once and completes the payment', async () => {
    const h = harness();
    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'COMPLETED', paymentRef: 'pay-1' });
    expect(result.cached).toBeUndefined();
    expect(h.wallet.calls).toEqual(['hold', 'capture']);
    expect(h.biller.calls).toBe(1);
    expect(h.store.payments[0].lifecycle.state).toBe(PaymentState.COMPLETED);
    expect(h.store.payments[0].amounts.commission.toString()).toBe('0.00');
    expect(h.audit.records.map((r) => r.type)).toEqual(['HOLD', 'CAPTURE']);
    expect(h.notifications.events[0].kind).toBe('COMPLETED');
    expect(h.requery.cancelled).toEqual(['pay-1']);
  });

  it('credits 40% HALF_UP commission only for agents on completion', async () => {
    const h = harness();
    h.quotes.quote = {
      ...h.quotes.quote,
      billerCode: 'TOPUPNET',
      principal: Money.parse('150.50'),
      quotedFee: Money.parse('2.26'),
      quotedTotal: Money.parse('152.76'),
    };
    h.quotes.fee = { fee: Money.parse('2.26'), total: Money.parse('152.76'), changed: false };

    const result = await h.orchestrator.process(
      payInput({ payerRole: 'AGENT', payerId: 'agent-1', customerId: 'customer-1' }),
    );

    expect(result.status).toBe('COMPLETED');
    expect(h.wallet.credits.map((amount) => amount.toString())).toEqual(['0.90']);
    expect(h.store.payments[0].amounts.commission.toString()).toBe('0.90');
    expect(h.audit.records.map((r) => r.type)).toEqual(['HOLD', 'COMMISSION', 'CAPTURE']);
  });

  it('rejects insufficient funds without holding or calling the biller', async () => {
    const h = harness();
    h.wallet.holdOk = false;

    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'REJECTED', reason: 'insufficient funds' });
    expect(h.wallet.calls).toEqual(['hold']);
    expect(h.biller.calls).toBe(0);
    expect(h.store.payments[0].lifecycle.state).toBe(PaymentState.REJECTED);
  });

  it('rejects fraud failures before any hold or biller call', async () => {
    const h = harness();
    h.fraud.decision = { decision: 'REJECTED', code: 'DAILY_LIMIT', reason: 'daily limit exceeded' };

    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'REJECTED', reason: 'daily limit exceeded' });
    expect(h.wallet.calls).toEqual([]);
    expect(h.biller.calls).toBe(0);
  });

  it('requires re-confirmation when the fee changes at payment time', async () => {
    const h = harness();
    h.quotes.fee = { fee: Money.zero(), total: principal, changed: true };

    await expect(h.orchestrator.process(payInput())).rejects.toBeInstanceOf(
      PaymentReConfirmationRequiredError,
    );
    expect(h.store.payments).toHaveLength(0);
    expect(h.biller.calls).toBe(0);
  });

  it('replays a cached result for an identical request', async () => {
    const h = harness();
    const key = buildIdempotencyKeyRecord({
      actorId: 'customer-1',
      endpoint: '/payments',
      key: 'K1',
      requestHash: hashRequestPayload(requestPayload),
      createdAt: now,
    });
    h.idempotency.records.set(compositeIdempotencyKey(key), {
      ...key,
      status: 'COMPLETED',
      responseCode: 200,
      responseBody: JSON.stringify({ status: 'COMPLETED', paymentRef: 'original' }),
    });

    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'COMPLETED', paymentRef: 'original', cached: true });
    expect(h.store.payments).toHaveLength(0);
    expect(h.biller.calls).toBe(0);
  });

  it('conflicts when the same key is reused with a different payload', async () => {
    const h = harness();
    const key = buildIdempotencyKeyRecord({
      actorId: 'customer-1',
      endpoint: '/payments',
      key: 'K1',
      requestHash: hashRequestPayload({ quoteId: 'different' }),
      createdAt: now,
    });
    h.idempotency.records.set(compositeIdempotencyKey(key), key);

    await expect(h.orchestrator.process(payInput())).rejects.toBeInstanceOf(PaymentConflictError);
    expect(h.store.payments).toHaveLength(0);
  });

  it('blocks a second payment for the same bill while one is in flight', async () => {
    const h = harness();
    h.store.sameBill = [
      {
        ...h.store.payments[0],
        paymentRef: 'existing',
        billerCode: 'ELECTROCO',
        subscriberIdentifier: '12345678',
        lifecycle: {
          state: PaymentState.SENT_TO_BILLER,
          transitions: [],
        },
      },
    ];

    await expect(h.orchestrator.process(payInput())).rejects.toBeInstanceOf(SameBillInProgressError);
    expect(h.store.payments).toHaveLength(0);
  });

  it('moves a timeout to Unknown, keeps funds held and persists 1/5/15 minute re-queries', async () => {
    const h = harness();
    h.biller.result = { outcome: 'TIMEOUT' };

    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'UNKNOWN', message: 'Sent / Processing' });
    expect(h.store.payments[0].lifecycle.state).toBe(PaymentState.UNKNOWN);
    expect(h.wallet.calls).toEqual(['hold']);
    expect(h.requery.scheduled[0].attempts.map((a) => a.scheduledAt.getTime() - now.getTime())).toEqual([
      60_000, 300_000, 900_000,
    ]);
  });

  it('refuses, releases the full hold and ends Refunded', async () => {
    const h = harness();
    h.biller.result = { outcome: 'REFUSED', failureReason: 'amount mismatch' };

    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'REFUNDED', reason: 'amount mismatch' });
    expect(h.wallet.calls).toEqual(['hold', 'release']);
    expect(h.store.payments[0].lifecycle.transitions.map((t) => t.toState)).toContain(PaymentState.FAILED);
    expect(h.store.payments[0].lifecycle.state).toBe(PaymentState.REFUNDED);
    expect(h.notifications.events[0].kind).toBe('FAILED');
  });

  it('leaves NetCo payments in FundsHeld without a live biller call', async () => {
    const h = harness();
    h.quotes.quote = { ...h.quotes.quote, billerCode: 'NETCO', billerMode: 'BATCH' };

    const result = await h.orchestrator.process(payInput());

    expect(result).toMatchObject({ status: 'FUNDS_HELD', message: 'Sent / Processing' });
    expect(h.biller.calls).toBe(0);
    expect(h.store.payments[0].lifecycle.state).toBe(PaymentState.FUNDS_HELD);
  });

  it('computes commission and re-query schedules with fixed core rules', () => {
    expect(calculateCommission(Money.parse('2.50'), true).toString()).toBe('1.00');
    expect(calculateCommission(Money.parse('2.26'), true).toString()).toBe('0.90');
    expect(calculateCommission(Money.parse('2.26'), false).toString()).toBe('0.00');
    expect(calculateCommission(Money.zero(), true).toString()).toBe('0.00');
    expect(buildRequerySchedule(now).map((a) => a.attemptNumber)).toEqual([1, 2, 3]);
  });
});
