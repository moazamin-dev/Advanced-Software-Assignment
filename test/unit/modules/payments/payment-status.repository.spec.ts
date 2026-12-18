import { TypeOrmPaymentStatusRepository } from '@app/modules/payments/persistence/typeorm-payment-status.repository';

describe('TypeOrmPaymentStatusRepository', () => {
  const reference = 'cc042418-4b95-4f89-82aa-34ac96fff29b';

  it('reads the current state from the payments table by reference', async () => {
    const query = jest.fn().mockResolvedValue([{ state: 'UNKNOWN' }]);
    const repo = new TypeOrmPaymentStatusRepository({ query } as any);

    await expect(repo.getStatus(reference)).resolves.toBe('UNKNOWN');
    expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM payments'), [reference]);
  });

  it('returns null for non-payment references such as top-ups', async () => {
    const repo = new TypeOrmPaymentStatusRepository({ query: jest.fn().mockResolvedValue([]) } as any);

    await expect(repo.getStatus('topup:58a04a07')).resolves.toBeNull();
  });
});
