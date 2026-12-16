import { Money } from '../../common/money/money';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import { FraudCheckGate } from './fraud-check.gate';
import { FraudContext } from './fraud-check';

function context(overrides: Partial<FraudContext> = {}): FraudContext {
  return {
    payerRole: 'CUSTOMER',
    customer: {
      accountId: '7',
      status: 'ACTIVE',
      blockedUntil: null,
      verificationLevel: 'VERIFIED',
    },
    principal: Money.parse('100.00'),
    now: new Date('2026-12-15T10:00:00.000Z'),
    cairoBusinessDate: '2026-12-15',
    initiatedRequestsInLast60Seconds: 0,
    dailyConsumedPrincipal: Money.zero(),
    ...overrides,
  };
}

describe('FraudCheckGate', () => {
  it('clears expired velocity blocks before evaluating', async () => {
    const queries: string[] = [];
    const manager = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
        return [];
      }),
    };
    const gate = new FraudCheckGate({ manager } as unknown as PaymentUnitOfWork);

    await expect(gate.evaluate(context())).resolves.toMatchObject({ decision: 'APPROVED' });
    expect(queries.some((sql) => sql.includes("status = 'ACTIVE'") && sql.includes('VELOCITY_BLOCKED'))).toBe(true);
  });

  it('persists a 10-minute velocity block when the sixth request arrives', async () => {
    const updates: unknown[][] = [];
    const manager = {
      query: jest.fn(async (_sql: string, params?: unknown[]) => {
        if (params) updates.push(params);
        return [];
      }),
    };
    const gate = new FraudCheckGate({ manager } as unknown as PaymentUnitOfWork);

    const decision = await gate.evaluate(context({ initiatedRequestsInLast60Seconds: 6 }));
    expect(decision).toMatchObject({ decision: 'REJECTED', code: 'VELOCITY_LIMIT' });
    expect(updates.some((params) => params[0] === '7' && params[1] instanceof Date)).toBe(true);
  });
});
