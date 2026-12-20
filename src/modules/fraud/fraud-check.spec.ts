import { Money } from '../../common/money/money';
import {
  AccountStatusCheck,
  DailyLimitCheck,
  FraudCheckChain,
  FraudCheckHandler,
  FraudContext,
  SinglePaymentLimitCheck,
  VelocityCheck,
  VELOCITY_BLOCK_MS,
  dailyPaymentLimit,
  defaultFraudHandlers,
} from './fraud-check';

describe('Fraud chain (FR-9 / FR-18 / FR-19)', () => {
  const now = new Date('2026-12-15T10:00:00Z');

  const context = (overrides: Partial<FraudContext> = {}): FraudContext => ({
    payerRole: 'CUSTOMER',
    customer: { status: 'ACTIVE', blockedUntil: null, verificationLevel: 'BASIC' },
    principal: Money.parse('100.00'),
    now,
    cairoBusinessDate: '2026-12-15',
    initiatedRequestsInLast60Seconds: 0,
    dailyConsumedPrincipal: Money.zero(),
    ...overrides,
  });

  it('applies checks in order and stops at the first rejection', () => {
    const calls: string[] = [];
    const recording = (name: string, decision: ReturnType<FraudCheckHandler['handle']>): FraudCheckHandler => ({
      name,
      handle: () => {
        calls.push(name);
        return decision;
      },
    });

    const chain = new FraudCheckChain([
      recording('account', { decision: 'REJECTED', code: 'ACCOUNT_BLOCKED', reason: 'account blocked' }),
      recording('velocity', { decision: 'REJECTED', code: 'VELOCITY_LIMIT', reason: 'velocity limit' }),
    ]);

    expect(chain.evaluate(context())).toMatchObject({ code: 'ACCOUNT_BLOCKED' });
    expect(calls).toEqual(['account']);
  });

  it('rejects a blocked account and reports the remaining block time', () => {
    const decision = new AccountStatusCheck().handle(
      context({
        customer: {
          status: 'VELOCITY_BLOCKED',
          blockedUntil: new Date(now.getTime() + 6 * 60_000),
          verificationLevel: 'BASIC',
        },
      }),
    );

    expect(decision).toMatchObject({
      decision: 'REJECTED',
      code: 'ACCOUNT_BLOCKED',
      reason: 'account temporarily blocked',
      remainingMs: 6 * 60_000,
    });
  });

  it('rejects a support block without an automatic expiry', () => {
    const decision = new AccountStatusCheck().handle(
      context({
        customer: { status: 'BLOCKED', blockedUntil: null, verificationLevel: 'BASIC' },
      }),
    );
    expect(decision).toMatchObject({
      decision: 'REJECTED',
      code: 'ACCOUNT_BLOCKED',
      reason: 'account blocked',
    });
  });

  it('treats an expired block as automatically unblocked', () => {
    const decision = new AccountStatusCheck().handle(
      context({
        customer: {
          status: 'VELOCITY_BLOCKED',
          blockedUntil: new Date(now.getTime() - 1),
          verificationLevel: 'BASIC',
        },
      }),
    );
    expect(decision.decision).toBe('APPROVED');
  });

  it('allows five distinct Initiated requests and blocks the sixth for ten minutes', () => {
    const check = new VelocityCheck();
    expect(check.handle(context({ initiatedRequestsInLast60Seconds: 5 })).decision).toBe('APPROVED');

    const sixth = check.handle(context({ initiatedRequestsInLast60Seconds: 6 }));
    expect(sixth).toMatchObject({
      decision: 'REJECTED',
      code: 'VELOCITY_LIMIT',
      reason: 'velocity limit',
      blockForMs: VELOCITY_BLOCK_MS,
      blockedUntil: new Date(now.getTime() + VELOCITY_BLOCK_MS),
    });
  });

  it('exempts agent traffic from customer velocity checks', () => {
    const decision = new VelocityCheck().handle(
      context({ payerRole: 'AGENT', initiatedRequestsInLast60Seconds: 8 }),
    );
    expect(decision.decision).toBe('APPROVED');
  });

  it('uses inclusive single-payment bounds and the exact FR-18 reasons', () => {
    const check = new SinglePaymentLimitCheck();
    expect(check.handle(context({ principal: Money.parse('4.99') })).reason).toBe(
      'below minimum payment (5.00 EGP)',
    );
    expect(check.handle(context({ principal: Money.parse('5.00') })).decision).toBe('APPROVED');
    expect(check.handle(context({ principal: Money.parse('10000.00') })).decision).toBe('APPROVED');
    expect(check.handle(context({ principal: Money.parse('10000.01') })).reason).toBe(
      'single payment limit exceeded (maximum 10,000.00 EGP)',
    );
  });

  it('checks the single-payment limit before the daily limit', () => {
    const decision = new FraudCheckChain().evaluate(
      context({
        principal: Money.parse('10500.00'),
        dailyConsumedPrincipal: Money.parse('4950.00'),
      }),
    );
    expect(decision).toMatchObject({
      decision: 'REJECTED',
      code: 'SINGLE_PAYMENT_MAX',
      reason: 'single payment limit exceeded (maximum 10,000.00 EGP)',
    });
  });

  it('allows the exact daily principal boundary and excludes fees', () => {
    const check = new DailyLimitCheck();
    const base = context({ dailyConsumedPrincipal: Money.parse('4950.00') });

    expect(check.handle({ ...base, principal: Money.parse('50.00') }).decision).toBe('APPROVED');
    expect(check.handle({ ...base, principal: Money.parse('50.01') })).toMatchObject({
      decision: 'REJECTED',
      code: 'DAILY_LIMIT',
      reason: 'daily limit exceeded',
      remainingAllowance: Money.parse('50.00'),
    });
  });

  it('honours runtime limit overrides from system configuration (FR-24)', () => {
    const handlers = defaultFraudHandlers({
      singlePaymentMax: Money.parse('500.00'),
      dailyPayment: { BASIC: Money.parse('100.00') },
    });
    const single = handlers.find((h) => h.name === 'SinglePaymentLimitCheck')!;
    const daily = handlers.find((h) => h.name === 'DailyLimitCheck')!;

    expect(single.handle(context({ principal: Money.parse('600.00') }))).toMatchObject({
      decision: 'REJECTED',
      code: 'SINGLE_PAYMENT_MAX',
    });
    expect(
      daily.handle(context({ principal: Money.parse('10.00'), dailyConsumedPrincipal: Money.parse('95.00') })),
    ).toMatchObject({ decision: 'REJECTED', code: 'DAILY_LIMIT', limit: Money.parse('100.00') });
  });

  it('uses Basic 5,000 and Verified 30,000 principal limits', () => {
    expect(dailyPaymentLimit('BASIC').toString()).toBe('5000.00');
    expect(dailyPaymentLimit('VERIFIED').toString()).toBe('30000.00');
    expect(
      new DailyLimitCheck().handle(
        context({
          principal: Money.parse('10000.00'),
          dailyConsumedPrincipal: Money.zero(),
          customer: { status: 'ACTIVE', blockedUntil: null, verificationLevel: 'VERIFIED' },
        }),
      ).decision,
    ).toBe('APPROVED');
  });
});
