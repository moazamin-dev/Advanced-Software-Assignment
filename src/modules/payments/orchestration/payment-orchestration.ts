import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Money } from '../../../common/money/money';
import { cairoBusinessDate } from '../../../common/time/cairo';
import {
  FraudAccount,
  FraudContext,
  FraudDecision,
} from '../../fraud/fraud-check';
import {
  IdempotencyKeyRecord,
  IdempotencyScope,
  IdempotencyStatus,
  buildIdempotencyKeyRecord,
  evaluateIdempotency,
  hashRequestPayload,
} from '../idempotency/idempotency';
import {
  PaymentState,
  PaymentStateSnapshot,
  createInitiatedState,
  transitionPayment,
} from '../state/payment-state';

export type PayerRole = 'CUSTOMER' | 'AGENT';
export type BillerMode = 'LIVE' | 'BATCH';
export type BillerPaymentOutcome = 'SUCCESS' | 'REFUSED' | 'TIMEOUT' | 'MALFORMED';

export interface QuoteForPayment {
  readonly quoteId: string;
  /** DB quote FK; optional for pure-domain tests. */
  readonly billerId?: string;
  readonly billerCode: string;
  readonly billerMode: BillerMode;
  readonly subscriberIdentifier: string;
  readonly principal: Money;
  readonly quotedFee: Money;
  readonly quotedTotal: Money;
  readonly expiresAt: Date;
}

export interface FeeEvaluation {
  readonly fee: Money;
  readonly total: Money;
  readonly changed: boolean;
}

export interface PaymentAmounts {
  readonly principal: Money;
  readonly fee: Money;
  readonly total: Money;
  readonly commission: Money;
}

export interface PaymentRecord {
  readonly paymentRef: string;
  readonly quoteId: string;
  readonly customerId: string;
  readonly payerId: string;
  /** Funding wallet id; optional for pure-domain tests, required by the DB adapter. */
  readonly payerWalletId?: string;
  readonly payerRole: PayerRole;
  readonly billerCode: string;
  readonly subscriberIdentifier: string;
  readonly amounts: PaymentAmounts;
  readonly cairoBusinessDate: string;
  readonly createdAt: Date;
  readonly lifecycle: PaymentStateSnapshot;
}

export interface BillerPaymentResult {
  readonly outcome: BillerPaymentOutcome;
  readonly billerReference?: string;
  readonly failureReason?: string;
  readonly rawResponse?: string;
}

export interface RequeryAttempt {
  readonly attemptNumber: 1 | 2 | 3;
  readonly scheduledAt: Date;
  readonly status: 'PENDING';
}

export interface PayBillFraudInput {
  readonly customer: FraudAccount;
  readonly initiatedRequestsInLast60Seconds: number;
  readonly dailyConsumedPrincipal: Money;
}

export interface PayBillInput {
  readonly actorId: string;
  readonly customerId: string;
  readonly payerId: string;
  readonly payerRole: PayerRole;
  readonly payerWalletId: string;
  readonly quoteId: string;
  readonly idempotencyKey: string;
  readonly requestPayload: unknown;
  readonly fraud: PayBillFraudInput;
  readonly now?: Date;
  readonly paymentRef?: string;
}

export type PaymentProcessStatus = 'COMPLETED' | 'REFUNDED' | 'UNKNOWN' | 'FUNDS_HELD' | 'REJECTED';

export interface PaymentProcessResult {
  readonly status: PaymentProcessStatus;
  readonly paymentRef?: string;
  readonly reason?: string;
  readonly message?: string;
  readonly amounts?: PaymentAmounts;
  readonly cached?: boolean;
}

export interface QuoteGate {
  loadUsable(quoteId: string, now: Date): Promise<QuoteForPayment>;
  evaluateFee(quote: QuoteForPayment, now: Date): Promise<FeeEvaluation>;
}

export interface FraudGate {
  evaluate(context: FraudContext): Promise<FraudDecision>;
}

export interface IdempotencyGate {
  find(scope: IdempotencyScope): Promise<IdempotencyKeyRecord | null>;
  reserve(record: IdempotencyKeyRecord): Promise<void>;
  complete(
    record: IdempotencyKeyRecord,
    status: IdempotencyStatus,
    responseCode: number,
    responseBody: string,
  ): Promise<void>;
}

export interface PaymentStore {
  create(payment: PaymentRecord): Promise<PaymentRecord>;
  save(payment: PaymentRecord): Promise<void>;
  findSameBillInProgress(
    billerCode: string,
    subscriberIdentifier: string,
    customerId: string,
  ): Promise<PaymentRecord[]>;
  recordBillerResponse(input: {
    paymentRef: string;
    outcome: BillerPaymentOutcome;
    billerReference?: string;
    rawResponse?: string;
    occurredAt: Date;
  }): Promise<void>;
}

export interface HoldResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface WalletGate {
  hold(input: {
    walletId: string;
    paymentRef: string;
    amount: Money;
    cairoBusinessDate: string;
    actorId: string;
  }): Promise<HoldResult>;
  capture(input: { paymentRef: string; amount: Money; actorId: string }): Promise<void>;
  release(input: { paymentRef: string; amount: Money; actorId: string }): Promise<void>;
  creditCommission(input: {
    paymentRef: string;
    amount: Money;
    agentId: string;
    actorId: string;
  }): Promise<void>;
}

export const PAYMENT_QUOTE_GATE = Symbol('PAYMENT_QUOTE_GATE');
export const PAYMENT_FRAUD_GATE = Symbol('PAYMENT_FRAUD_GATE');
export const PAYMENT_IDEMPOTENCY_GATE = Symbol('PAYMENT_IDEMPOTENCY_GATE');
export const PAYMENT_STORE = Symbol('PAYMENT_STORE');
export const PAYMENT_WALLET_GATE = Symbol('PAYMENT_WALLET_GATE');
export const PAYMENT_AUDIT_GATE = Symbol('PAYMENT_AUDIT_GATE');
export const PAYMENT_BILLER_GATEWAY = Symbol('PAYMENT_BILLER_GATEWAY');
export const PAYMENT_REQUERY_GATE = Symbol('PAYMENT_REQUERY_GATE');
export const PAYMENT_NOTIFICATION_GATE = Symbol('PAYMENT_NOTIFICATION_GATE');

export interface AuditGate {
  record(input: {
    type: 'REJECTED' | 'HOLD' | 'CAPTURE' | 'COMMISSION' | 'RELEASE' | 'COMPLETED' | 'UNKNOWN';
    actorId: string;
    paymentRef: string;
    amount: Money;
    reason?: string;
    occurredAt: Date;
  }): Promise<void>;
}

export interface BillerPaymentGateway {
  pay(input: {
    paymentRef: string;
    billerCode: string;
    subscriberIdentifier: string;
    principal: Money;
    quoteId?: string;
  }): Promise<BillerPaymentResult>;
}

export interface RequeryGate {
  schedule(input: { paymentRef: string; attempts: RequeryAttempt[] }): Promise<void>;
  cancel(input: { paymentRef: string }): Promise<void>;
}

export interface NotificationGate {
  enqueue(input: {
    paymentRef: string;
    kind: 'COMPLETED' | 'FAILED';
    customerId: string;
    payerId: string;
    reason?: string;
  }): Promise<void>;
}

export class PaymentConflictError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'PaymentConflictError';
  }
}

export class PaymentQuoteExpiredError extends Error {
  constructor() {
    super('Quote expired; request a new inquiry');
    this.name = 'PaymentQuoteExpiredError';
  }
}

export class PaymentReConfirmationRequiredError extends Error {
  constructor(quotedTotal: Money, currentTotal: Money) {
    super(`Fee changed at payment time; re-confirm total (quoted ${quotedTotal.toString()}, current ${currentTotal.toString()})`);
    this.name = 'PaymentReConfirmationRequiredError';
  }
}

export class SameBillInProgressError extends Error {
  constructor() {
    super('Same bill already has a payment in progress');
    this.name = 'SameBillInProgressError';
  }
}

export const AGENT_COMMISSION_RATE = '0.4';
export const REQUERY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000] as const;

export function calculateCommission(fee: Money, isAgentPayment: boolean): Money {
  if (!isAgentPayment || fee.isZero()) return Money.zero();
  return fee.multiply(AGENT_COMMISSION_RATE).roundToCents();
}

export function buildRequerySchedule(enteredUnknownAt: Date): RequeryAttempt[] {
  return REQUERY_DELAYS_MS.map((delay, index) => ({
    attemptNumber: (index + 1) as 1 | 2 | 3,
    scheduledAt: new Date(enteredUnknownAt.getTime() + delay),
    status: 'PENDING' as const,
  }));
}

export function assertNoSameBillInProgress(
  payments: readonly PaymentRecord[],
  candidate: Pick<PaymentRecord, 'billerCode' | 'subscriberIdentifier'>,
): void {
  const blocked = payments.some(
    (p) =>
      p.billerCode === candidate.billerCode &&
      p.subscriberIdentifier === candidate.subscriberIdentifier &&
      (p.lifecycle.state === PaymentState.SENT_TO_BILLER || p.lifecycle.state === PaymentState.UNKNOWN),
  );
  if (blocked) throw new SameBillInProgressError();
}

export function resolvePaymentAmounts(
  quote: QuoteForPayment,
  fee: FeeEvaluation,
  now: Date,
): PaymentAmounts {
  if (now.getTime() > quote.expiresAt.getTime()) throw new PaymentQuoteExpiredError();

  const principal = quote.principal.roundToCents();
  const quotedFee = quote.quotedFee.roundToCents();
  const quotedTotal = quote.quotedTotal.roundToCents();
  const currentFee = fee.fee.roundToCents();
  const currentTotal = fee.total.roundToCents();

  const changed =
    fee.changed || currentFee.toString() !== quotedFee.toString() || currentTotal.toString() !== quotedTotal.toString();
  if (changed) throw new PaymentReConfirmationRequiredError(quotedTotal, currentTotal);

  return { principal, fee: currentFee, total: currentTotal, commission: Money.zero() };
}

export function targetStateForBillerOutcome(outcome: BillerPaymentOutcome): PaymentState {
  switch (outcome) {
    case 'SUCCESS':
      return PaymentState.COMPLETED;
    case 'REFUSED':
      return PaymentState.FAILED;
    case 'TIMEOUT':
    case 'MALFORMED':
      return PaymentState.UNKNOWN;
  }
}

function triggerForBillerOutcome(outcome: BillerPaymentOutcome): string {
  switch (outcome) {
    case 'SUCCESS':
      return 'BILLER_SUCCESS';
    case 'REFUSED':
      return 'BILLER_REFUSED';
    case 'TIMEOUT':
      return 'BILLER_TIMEOUT';
    case 'MALFORMED':
      return 'BILLER_MALFORMED_RESPONSE';
  }
}

function paymentAmounts(payment: PaymentRecord): PaymentAmounts {
  return payment.amounts;
}

/**
 * Pure payment orchestration: all side effects go through narrow ports so the
 * same logic can be driven by unit-test fakes now and Nest/TypeORM adapters later.
 */
@Injectable()
export class PaymentOrchestrator {
  constructor(
    @Inject(PAYMENT_QUOTE_GATE) private readonly quoteGate: QuoteGate,
    @Inject(PAYMENT_FRAUD_GATE) private readonly fraudGate: FraudGate,
    @Inject(PAYMENT_IDEMPOTENCY_GATE) private readonly idempotencyGate: IdempotencyGate,
    @Inject(PAYMENT_STORE) private readonly paymentStore: PaymentStore,
    @Inject(PAYMENT_WALLET_GATE) private readonly walletGate: WalletGate,
    @Inject(PAYMENT_AUDIT_GATE) private readonly auditGate: AuditGate,
    @Inject(PAYMENT_BILLER_GATEWAY) private readonly billerGateway: BillerPaymentGateway,
    @Inject(PAYMENT_REQUERY_GATE) private readonly requeryGate: RequeryGate,
    @Inject(PAYMENT_NOTIFICATION_GATE) private readonly notificationGate: NotificationGate,
  ) {}

  async process(input: PayBillInput): Promise<PaymentProcessResult> {
    const now = input.now ?? new Date();
    const idemRecord = buildIdempotencyKeyRecord({
      actorId: input.actorId,
      endpoint: '/payments',
      key: input.idempotencyKey,
      requestHash: hashRequestPayload(input.requestPayload),
      createdAt: now,
    });
    const existing = await this.idempotencyGate.find(idemRecord);
    const evaluation = evaluateIdempotency(existing, idemRecord, now);
    if (evaluation.outcome === 'CONFLICT') {
      throw new PaymentConflictError(evaluation.reason ?? 'idempotency conflict');
    }
    if (evaluation.outcome === 'REPLAY') {
      return this.cachedResult(evaluation.record!);
    }
    await this.idempotencyGate.reserve(idemRecord);

    const quote = await this.quoteGate.loadUsable(input.quoteId, now);
    const feeEvaluation = await this.quoteGate.evaluateFee(quote, now);
    const amounts = resolvePaymentAmounts(quote, feeEvaluation, now);

    const inProgress = await this.paymentStore.findSameBillInProgress(
      quote.billerCode,
      quote.subscriberIdentifier,
      input.customerId,
    );
    assertNoSameBillInProgress(inProgress, quote);

    let payment: PaymentRecord = {
      paymentRef: input.paymentRef ?? randomUUID(),
      quoteId: input.quoteId,
      customerId: input.customerId,
      payerId: input.payerId,
      payerWalletId: input.payerWalletId,
      payerRole: input.payerRole,
      billerCode: quote.billerCode,
      subscriberIdentifier: quote.subscriberIdentifier,
      amounts,
      cairoBusinessDate: cairoBusinessDate(now),
      createdAt: now,
      lifecycle: createInitiatedState(input.actorId, now),
    };
    payment = await this.paymentStore.create(payment);

    const decision = await this.fraudGate.evaluate({
      payerRole: input.payerRole,
      customer: input.fraud.customer,
      principal: amounts.principal,
      now,
      cairoBusinessDate: payment.cairoBusinessDate,
      initiatedRequestsInLast60Seconds: input.fraud.initiatedRequestsInLast60Seconds,
      dailyConsumedPrincipal: input.fraud.dailyConsumedPrincipal,
    });
    if (decision.decision === 'REJECTED') {
      return this.rejectPayment(payment, idemRecord, decision.reason ?? 'fraud check failed', 'FRAUD_REJECTED', input.actorId, now);
    }

    const hold = await this.walletGate.hold({
      walletId: input.payerWalletId,
      paymentRef: payment.paymentRef,
      amount: amounts.total,
      cairoBusinessDate: payment.cairoBusinessDate,
      actorId: input.actorId,
    });
    if (!hold.ok) {
      return this.rejectPayment(payment, idemRecord, hold.reason ?? 'insufficient funds', 'HOLD_FAILED', input.actorId, now);
    }

    await this.auditGate.record({
      type: 'HOLD',
      actorId: input.actorId,
      paymentRef: payment.paymentRef,
      amount: amounts.total,
      occurredAt: now,
    });
    payment = this.transition(payment, PaymentState.FUNDS_HELD, 'FUNDS_HELD', input.actorId, now);
    await this.paymentStore.save(payment);

    if (quote.billerMode === 'BATCH') {
      const result: PaymentProcessResult = {
        status: 'FUNDS_HELD',
        paymentRef: payment.paymentRef,
        message: 'Sent / Processing',
        amounts: paymentAmounts(payment),
      };
      await this.completeIdempotency(idemRecord, 'FUNDS_HELD', 202, result);
      return result;
    }

    payment = this.transition(payment, PaymentState.SENT_TO_BILLER, 'SENT_TO_BILLER', input.actorId, now);
    await this.paymentStore.save(payment);

    const billerResult = await this.billerGateway.pay({
      paymentRef: payment.paymentRef,
      billerCode: quote.billerCode,
      subscriberIdentifier: quote.subscriberIdentifier,
      principal: amounts.principal,
      quoteId: quote.quoteId,
    });
    await this.paymentStore.recordBillerResponse({
      paymentRef: payment.paymentRef,
      outcome: billerResult.outcome,
      billerReference: billerResult.billerReference,
      rawResponse: billerResult.rawResponse,
      occurredAt: now,
    });

    if (billerResult.outcome === 'TIMEOUT' || billerResult.outcome === 'MALFORMED') {
      payment = this.transition(
        payment,
        PaymentState.UNKNOWN,
        triggerForBillerOutcome(billerResult.outcome),
        'SYSTEM',
        now,
      );
      await this.paymentStore.save(payment);
      await this.requeryGate.schedule({
        paymentRef: payment.paymentRef,
        attempts: buildRequerySchedule(now),
      });
      await this.auditGate.record({
        type: 'UNKNOWN',
        actorId: 'SYSTEM',
        paymentRef: payment.paymentRef,
        amount: amounts.total,
        reason: billerResult.outcome,
        occurredAt: now,
      });
      const result: PaymentProcessResult = {
        status: 'UNKNOWN',
        paymentRef: payment.paymentRef,
        message: 'Sent / Processing',
        amounts: paymentAmounts(payment),
      };
      await this.completeIdempotency(idemRecord, 'UNKNOWN', 202, result);
      return result;
    }

    if (billerResult.outcome === 'REFUSED') {
      payment = this.transition(payment, PaymentState.FAILED, 'BILLER_REFUSED', 'SYSTEM', now);
      await this.walletGate.release({
        paymentRef: payment.paymentRef,
        amount: amounts.total,
        actorId: 'SYSTEM',
      });
      await this.auditGate.record({
        type: 'RELEASE',
        actorId: 'SYSTEM',
        paymentRef: payment.paymentRef,
        amount: amounts.total,
        reason: billerResult.failureReason ?? 'biller refused',
        occurredAt: now,
      });
      payment = this.transition(payment, PaymentState.REFUNDED, 'REFUND_RELEASE', 'SYSTEM', now);
      await this.paymentStore.save(payment);
      await this.requeryGate.cancel({ paymentRef: payment.paymentRef });
      await this.notificationGate.enqueue({
        paymentRef: payment.paymentRef,
        kind: 'FAILED',
        customerId: input.customerId,
        payerId: input.payerId,
        reason: billerResult.failureReason,
      });
      const result: PaymentProcessResult = {
        status: 'REFUNDED',
        paymentRef: payment.paymentRef,
        reason: billerResult.failureReason ?? 'biller refused',
        amounts: paymentAmounts(payment),
      };
      await this.completeIdempotency(idemRecord, 'REFUNDED', 200, result);
      return result;
    }

    const commission = calculateCommission(amounts.fee, input.payerRole === 'AGENT');
    payment = this.transition(payment, targetStateForBillerOutcome('SUCCESS'), 'BILLER_SUCCESS', 'SYSTEM', now);
    payment = { ...payment, amounts: { ...payment.amounts, commission } };
    await this.walletGate.capture({
      paymentRef: payment.paymentRef,
      amount: amounts.total,
      actorId: 'SYSTEM',
    });
    if (!commission.isZero()) {
      await this.walletGate.creditCommission({
        paymentRef: payment.paymentRef,
        amount: commission,
        agentId: input.payerId,
        actorId: 'SYSTEM',
      });
      await this.auditGate.record({
        type: 'COMMISSION',
        actorId: 'SYSTEM',
        paymentRef: payment.paymentRef,
        amount: commission,
        occurredAt: now,
      });
    }
    await this.auditGate.record({
      type: 'CAPTURE',
      actorId: 'SYSTEM',
      paymentRef: payment.paymentRef,
      amount: amounts.total,
      occurredAt: now,
    });
    await this.paymentStore.save(payment);
    await this.requeryGate.cancel({ paymentRef: payment.paymentRef });
    await this.notificationGate.enqueue({
      paymentRef: payment.paymentRef,
      kind: 'COMPLETED',
      customerId: input.customerId,
      payerId: input.payerId,
    });
    const result: PaymentProcessResult = {
      status: 'COMPLETED',
      paymentRef: payment.paymentRef,
      amounts: paymentAmounts(payment),
    };
    await this.completeIdempotency(idemRecord, 'COMPLETED', 200, result);
    return result;
  }

  private transition(
    payment: PaymentRecord,
    toState: PaymentState,
    trigger: string,
    actorId: string,
    occurredAt: Date,
  ): PaymentRecord {
    return {
      ...payment,
      lifecycle: transitionPayment(payment.lifecycle, toState, trigger, actorId, occurredAt),
    };
  }

  private async rejectPayment(
    payment: PaymentRecord,
    idemRecord: IdempotencyKeyRecord,
    reason: string,
    trigger: string,
    actorId: string,
    now: Date,
  ): Promise<PaymentProcessResult> {
    const rejected = this.transition(payment, PaymentState.REJECTED, trigger, actorId, now);
    await this.paymentStore.save(rejected);
    await this.auditGate.record({
      type: 'REJECTED',
      actorId,
      paymentRef: payment.paymentRef,
      amount: payment.amounts.total,
      reason,
      occurredAt: now,
    });
    const result: PaymentProcessResult = {
      status: 'REJECTED',
      paymentRef: payment.paymentRef,
      reason,
      amounts: paymentAmounts(rejected),
    };
    await this.completeIdempotency(idemRecord, 'REJECTED', 422, result);
    return result;
  }

  private async completeIdempotency(
    record: IdempotencyKeyRecord,
    status: IdempotencyStatus,
    responseCode: number,
    result: PaymentProcessResult,
  ): Promise<void> {
    await this.idempotencyGate.complete(record, status, responseCode, JSON.stringify(result));
  }

  private cachedResult(record: IdempotencyKeyRecord): PaymentProcessResult {
    let parsed: Partial<PaymentProcessResult> = {};
    if (record.responseBody) {
      try {
        parsed = JSON.parse(record.responseBody) as Partial<PaymentProcessResult>;
      } catch {
        parsed = { reason: 'cached response could not be decoded' };
      }
    }
    const fallback = record.status === 'IN_FLIGHT' ? 'REJECTED' : record.status;
    return { ...parsed, status: (parsed.status ?? fallback) as PaymentProcessStatus, cached: true };
  }
}
