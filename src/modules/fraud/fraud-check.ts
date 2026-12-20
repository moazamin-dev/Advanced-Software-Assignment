import { Money } from '../../common/money/money';
import { SINGLE_PAYMENT_MAX, SINGLE_PAYMENT_MIN } from '../billing/quotes/quote';

export type PayerRole = 'CUSTOMER' | 'AGENT';
export type VerificationLevel = 'BASIC' | 'VERIFIED';
export type FraudDecisionType = 'APPROVED' | 'REJECTED';

export type FraudRejectionCode =
  | 'ACCOUNT_BLOCKED'
  | 'VELOCITY_LIMIT'
  | 'BELOW_MINIMUM_PAYMENT'
  | 'SINGLE_PAYMENT_MAX'
  | 'DAILY_LIMIT';

export interface FraudAccount {
  /** Set by persistence adapters so a velocity rejection can be written back. */
  readonly accountId?: string;
  readonly status: 'ACTIVE' | 'BLOCKED' | 'VELOCITY_BLOCKED' | string;
  readonly blockedUntil: Date | null;
  readonly verificationLevel: VerificationLevel;
}

export interface FraudContext {
  readonly payerRole: PayerRole;
  readonly customer: FraudAccount;
  readonly principal: Money;
  readonly now: Date;
  readonly cairoBusinessDate: string;
  readonly initiatedRequestsInLast60Seconds: number;
  readonly dailyConsumedPrincipal: Money;
}

export interface FraudDecision {
  readonly decision: FraudDecisionType;
  readonly code?: FraudRejectionCode;
  readonly reason?: string;
  readonly blockedUntil?: Date;
  readonly remainingMs?: number;
  readonly blockForMs?: number;
  readonly limit?: Money;
  readonly remainingAllowance?: Money;
}

export interface FraudCheckHandler {
  readonly name: string;
  handle(context: FraudContext): FraudDecision;
}

export const VELOCITY_THRESHOLD = 5;
export const VELOCITY_WINDOW_MS = 60_000;
export const VELOCITY_BLOCK_MS = 10 * 60_000;

export const DAILY_PAYMENT_LIMITS: Readonly<Record<VerificationLevel, string>> = {
  BASIC: '5000.00',
  VERIFIED: '30000.00',
};

/** Runtime-editable overrides (from system configuration); static values are the fallback. */
export interface FraudLimits {
  readonly singlePaymentMin?: Money;
  readonly singlePaymentMax?: Money;
  readonly dailyPayment?: Partial<Record<VerificationLevel, Money>>;
}

export function dailyPaymentLimit(
  level: VerificationLevel,
  overrides?: Partial<Record<VerificationLevel, Money>>,
): Money {
  const override = overrides?.[level];
  if (override) return override.roundToCents();
  return Money.parse(DAILY_PAYMENT_LIMITS[level]).roundToCents();
}

function approve(): FraudDecision {
  return { decision: 'APPROVED' };
}

function reject(
  code: FraudRejectionCode,
  reason: string,
  extra: Partial<Omit<FraudDecision, 'decision' | 'code' | 'reason'>> = {},
): FraudDecision {
  return { decision: 'REJECTED', code, reason, ...extra };
}

function formatEgp(amount: Money): string {
  return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export class AccountStatusCheck implements FraudCheckHandler {
  readonly name = 'AccountStatusCheck';

  handle(context: FraudContext): FraudDecision {
    const { status, blockedUntil } = context.customer;
    if (status === 'ACTIVE') return approve();

    if (status === 'BLOCKED') {
      // Support blocks have no automatic expiry; only an explicit unblock clears the status.
      return reject('ACCOUNT_BLOCKED', 'account blocked', {
        ...(blockedUntil && blockedUntil.getTime() > context.now.getTime()
          ? { blockedUntil, remainingMs: blockedUntil.getTime() - context.now.getTime() }
          : {}),
      });
    }

    if (status === 'VELOCITY_BLOCKED') {
      if (blockedUntil && blockedUntil.getTime() > context.now.getTime()) {
        return reject('ACCOUNT_BLOCKED', 'account temporarily blocked', {
          blockedUntil,
          remainingMs: blockedUntil.getTime() - context.now.getTime(),
        });
      }
      // Expired timer: automatic unblock is effective even before a support job clears the flag.
      return approve();
    }

    return reject('ACCOUNT_BLOCKED', `account blocked: ${String(status)}`);
  }
}

export class VelocityCheck implements FraudCheckHandler {
  readonly name = 'VelocityCheck';

  handle(context: FraudContext): FraudDecision {
    // Agent traffic is exempt from the customer velocity rule (FR-17 / resolved ambiguities).
    if (context.payerRole === 'AGENT') return approve();
    if (context.initiatedRequestsInLast60Seconds <= VELOCITY_THRESHOLD) return approve();

    return reject('VELOCITY_LIMIT', 'velocity limit', {
      blockForMs: VELOCITY_BLOCK_MS,
      remainingMs: VELOCITY_BLOCK_MS,
      blockedUntil: new Date(context.now.getTime() + VELOCITY_BLOCK_MS),
    });
  }
}

export class SinglePaymentLimitCheck implements FraudCheckHandler {
  readonly name = 'SinglePaymentLimitCheck';
  private readonly min: Money;
  private readonly max: Money;

  constructor(limits: { min?: Money; max?: Money } = {}) {
    this.min = (limits.min ?? Money.parse(SINGLE_PAYMENT_MIN)).roundToCents();
    this.max = (limits.max ?? Money.parse(SINGLE_PAYMENT_MAX)).roundToCents();
  }

  handle(context: FraudContext): FraudDecision {
    const min = this.min;
    const max = this.max;
    const principal = context.principal.roundToCents();

    if (principal.cmp(min) < 0) {
      return reject('BELOW_MINIMUM_PAYMENT', `below minimum payment (${min.toString()} EGP)`);
    }
    if (principal.cmp(max) > 0) {
      return reject(
        'SINGLE_PAYMENT_MAX',
        `single payment limit exceeded (maximum ${formatEgp(max)} EGP)`,
      );
    }
    return approve();
  }
}

export class DailyLimitCheck implements FraudCheckHandler {
  readonly name = 'DailyLimitCheck';

  constructor(private readonly overrides?: Partial<Record<VerificationLevel, Money>>) {}

  handle(context: FraudContext): FraudDecision {
    const limit = dailyPaymentLimit(context.customer.verificationLevel, this.overrides);
    const consumed = context.dailyConsumedPrincipal.roundToCents();
    const remainingAllowance = Money.max(limit.subtract(consumed).roundToCents(), Money.zero());

    if (consumed.add(context.principal).roundToCents().cmp(limit) > 0) {
      return reject('DAILY_LIMIT', 'daily limit exceeded', { limit, remainingAllowance });
    }
    return approve();
  }
}

export function defaultFraudHandlers(limits: FraudLimits = {}): FraudCheckHandler[] {
  return [
    new AccountStatusCheck(),
    new VelocityCheck(),
    new SinglePaymentLimitCheck({ min: limits.singlePaymentMin, max: limits.singlePaymentMax }),
    new DailyLimitCheck(limits.dailyPayment),
  ];
}

/** Chain-of-responsibility: first rejection wins; single-payment check precedes daily limit. */
export class FraudCheckChain {
  constructor(private readonly handlers: FraudCheckHandler[] = defaultFraudHandlers()) {}

  evaluate(context: FraudContext): FraudDecision {
    for (const handler of this.handlers) {
      const decision = handler.handle(context);
      if (decision.decision === 'REJECTED') return decision;
    }
    return approve();
  }
}
