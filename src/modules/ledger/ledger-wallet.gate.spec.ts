import { Money } from '../../common/money/money';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import { LedgerWalletGate } from './ledger-wallet.gate';
import { LedgerRepository, NewLedgerEntry } from './ledger.repository';

function setup(available = '200.00') {
  const appended: NewLedgerEntry[] = [];
  const queryBuilder = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    setLock: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue({ id: 'w1' }),
  };
  const manager = {
    createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    query: jest.fn().mockImplementation((sql: string) => {
      if (sql.includes('payer_wallet_id')) return Promise.resolve([{ id: 'w1' }]);
      if (sql.includes('FROM payments')) return Promise.resolve([{ id: 'p1' }]);
      if (sql.includes('FROM wallets')) return Promise.resolve([{ id: 'agent-wallet' }]);
      return Promise.resolve([]);
    }),
  };
  const unitOfWork = { manager } as unknown as PaymentUnitOfWork;
  const ledger = {
    sumByBucket: jest.fn().mockImplementation((_walletId: string, bucket: string) =>
      Promise.resolve(Money.parse(bucket === 'AVAILABLE' ? available : '0.00')),
    ),
    append: jest.fn().mockImplementation((entries: readonly NewLedgerEntry[]) => {
      appended.push(...entries);
      return Promise.resolve();
    }),
  } as unknown as LedgerRepository;
  return { gate: new LedgerWalletGate(unitOfWork, ledger), appended, queryBuilder };
}

describe('LedgerWalletGate', () => {
  it('holds by moving the exact total from available to held', async () => {
    const { gate, appended, queryBuilder } = setup();
    const result = await gate.hold({
      walletId: 'w1',
      paymentRef: 'p1',
      amount: Money.parse('102.50'),
      cairoBusinessDate: '2026-12-15',
      actorId: '7',
    });

    expect(result).toEqual({ ok: true });
    expect(queryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');
    expect(appended).toHaveLength(2);
    expect(appended[0]).toMatchObject({
      entryType: 'HOLD',
      bucket: 'AVAILABLE',
      paymentId: 'p1',
      amount: Money.parse('-102.50'),
    });
    expect(appended[1]).toMatchObject({ bucket: 'HELD', amount: Money.parse('102.50') });
  });

  it('rejects a hold without writing ledger entries when funds are short', async () => {
    const { gate, appended } = setup('50.00');
    const result = await gate.hold({
      walletId: 'w1',
      paymentRef: 'p1',
      amount: Money.parse('102.50'),
      cairoBusinessDate: '2026-12-15',
      actorId: '7',
    });
    expect(result).toEqual({ ok: false, reason: 'insufficient funds' });
    expect(appended).toHaveLength(0);
  });

  it('releases held funds and captures completed funds with append-only entries', async () => {
    const { gate, appended } = setup();
    await gate.release({ paymentRef: 'p1', amount: Money.parse('102.50'), actorId: 'SYSTEM' });
    expect(appended.map((e) => e.bucket)).toEqual(['HELD', 'AVAILABLE']);

    appended.length = 0;
    await gate.capture({ paymentRef: 'p1', amount: Money.parse('102.50'), actorId: 'SYSTEM' });
    expect(appended).toHaveLength(1);
    expect(appended[0]).toMatchObject({ entryType: 'CAPTURE', bucket: 'HELD' });
  });

  it('credits agent commission to the agent wallet', async () => {
    const { gate, appended } = setup();
    await gate.creditCommission({
      paymentRef: 'p1',
      amount: Money.parse('1.00'),
      agentId: '9',
      actorId: 'SYSTEM',
    });
    expect(appended[0]).toMatchObject({
      walletId: 'agent-wallet',
      entryType: 'COMMISSION',
      bucket: 'AVAILABLE',
      amount: Money.parse('1.00'),
    });
  });
});
