import { DataSource, QueryFailedError } from 'typeorm';
import { DuplicateMobileError } from '@app/common/errors/errors';
import { SerializableTransactionRunner } from '@app/database/transaction-runner';

describe('SerializableTransactionRunner', () => {
  it('commits on success and returns work result', async () => {
    const manager = { id: 'tx-mgr' };
    const transaction = jest.fn(async (_iso: string, fn: (m: unknown) => Promise<unknown>) =>
      fn(manager),
    );
    const runner = new SerializableTransactionRunner({ transaction } as unknown as DataSource, 3);

    const result = await runner.run(async (m) => {
      expect(m).toBe(manager);
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('propagates non-retryable throws immediately', async () => {
    const transaction = jest.fn(async (_iso: string, fn: (m: unknown) => Promise<unknown>) =>
      fn({}),
    );
    const runner = new SerializableTransactionRunner({ transaction } as unknown as DataSource, 4);

    await expect(
      runner.run(async () => {
        throw new DuplicateMobileError();
      }),
    ).rejects.toBeInstanceOf(DuplicateMobileError);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('retries only 40001 and 40P01 serialization/deadlock failures up to maxAttempts', async () => {
    const serialErr = new QueryFailedError('SELECT 1', [], Object.assign(new Error('40001'), { code: '40001' }));
    const uniqueErr = new QueryFailedError('INSERT', [], Object.assign(new Error('23505'), { code: '23505' }));

    let calls = 0;
    const txSuccessOnThird = jest.fn(async () => {
      calls += 1;
      if (calls < 3) {
        throw serialErr;
      }
      return 'done';
    });
    const runner = new SerializableTransactionRunner(
      { transaction: txSuccessOnThird } as unknown as DataSource,
      3,
    );

    expect(await runner.run(async () => 'done')).toBe('done');
    expect(txSuccessOnThird).toHaveBeenCalledTimes(3);

    const txUnique = jest.fn(async () => {
      throw uniqueErr;
    });
    const runner2 = new SerializableTransactionRunner(
      { transaction: txUnique } as unknown as DataSource,
      3,
    );
    await expect(runner2.run(async () => 'never')).rejects.toBe(uniqueErr);
    expect(txUnique).toHaveBeenCalledTimes(1);
  });

  it('uses SERIALIZABLE isolation and stops after bounded retries', async () => {
    const deadlockErr = Object.assign(new Error('deadlock'), { code: '40P01' });
    const transaction = jest.fn(async (iso: string) => {
      expect(iso).toBe('SERIALIZABLE');
      throw deadlockErr;
    });
    const runner = new SerializableTransactionRunner({ transaction } as unknown as DataSource, 3);

    await expect(runner.run(async () => 'x')).rejects.toBe(deadlockErr);
    expect(transaction).toHaveBeenCalledTimes(3);
  });
});
