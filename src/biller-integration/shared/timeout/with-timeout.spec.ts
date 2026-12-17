import { TimeoutError, withTimeout } from './with-timeout';

describe('withTimeout', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rejects after 10,000 ms when the operation does not settle', async () => {
    const operation = jest.fn(() => new Promise<string>(() => undefined));
    const result = withTimeout(operation, { timeoutMs: 10_000 });
    const assertion = expect(result).rejects.toBeInstanceOf(TimeoutError);

    await jest.advanceTimersByTimeAsync(9_999);
    expect(operation).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    await assertion;

    expect(jest.getTimerCount()).toBe(0);
  });

  it('ignores a response that arrives after 12 seconds', async () => {
    let resolveLate: ((value: string) => void) | undefined;
    const result = withTimeout(
      () =>
        new Promise<string>((resolve) => {
          resolveLate = resolve;
        }),
      { timeoutMs: 10_000 },
    );
    const settled = result.then(
      (value) => ({ status: 'resolved' as const, value }),
      (error: unknown) => ({ status: 'rejected' as const, error }),
    );

    await jest.advanceTimersByTimeAsync(10_000);
    resolveLate?.('late response');
    await jest.advanceTimersByTimeAsync(2_000);

    const outcome = await settled;
    expect(outcome.status).toBe('rejected');
    if (outcome.status === 'rejected') {
      expect(outcome.error).toBeInstanceOf(TimeoutError);
    }
    expect(jest.getTimerCount()).toBe(0);
  });

  it('clears the timer when the operation settles before the timeout', async () => {
    await expect(
      withTimeout(async () => 'done', { timeoutMs: 10_000 }),
    ).resolves.toBe('done');

    expect(jest.getTimerCount()).toBe(0);
  });

  it('aborts the operation and clears the timer when the external signal aborts', async () => {
    const controller = new AbortController();
    let operationSignal: AbortSignal | undefined;
    const result = withTimeout(
      (signal) => {
        operationSignal = signal;
        return new Promise<string>(() => undefined);
      },
      { timeoutMs: 10_000, signal: controller.signal },
    );
    const assertion = expect(result).rejects.toThrow('cancelled');

    controller.abort(new Error('cancelled'));
    await assertion;

    expect(operationSignal?.aborted).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });
});
