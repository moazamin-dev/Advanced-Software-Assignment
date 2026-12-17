/**
 * Bounds an operation by a timeout while keeping cancellation explicit.
 * The operation receives an AbortSignal that fires on timeout or when the
 * caller's external signal aborts.
 */

/** Raised when an operation does not settle before its timeout. */
export class TimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Operation timed out after ${timeoutMs} ms`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface WithTimeoutOptions {
  readonly timeoutMs: number;
  /** Optional caller-owned cancellation signal. */
  readonly signal?: AbortSignal;
  /** Lets callers map the timeout onto a domain-specific error. */
  readonly createTimeoutError?: (timeoutMs: number) => Error;
}

/**
 * Runs `operation` with an AbortSignal and rejects with a timeout error once
 * `timeoutMs` elapses. A late result or rejection from the operation is
 * ignored. The timer and abort listener are always cleaned up.
 */
export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: WithTimeoutOptions,
): Promise<T> {
  const { timeoutMs, signal } = options;
  const createTimeoutError =
    options.createTimeoutError ?? ((ms: number) => new TimeoutError(ms));

  if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
    throw new RangeError(
      `timeoutMs must be a non-negative finite number, received ${timeoutMs}`,
    );
  }

  if (signal?.aborted) {
    throw signal.reason ?? new Error('Operation aborted');
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;

  const cleanup = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (signal && abortListener) {
      signal.removeEventListener('abort', abortListener);
      abortListener = undefined;
    }
  };

  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = createTimeoutError(timeoutMs);
        // Reject first so the timeout wins the race over abort-induced errors.
        reject(error);
        controller.abort(error);
      }, timeoutMs);
    });

    const aborted = new Promise<never>((_resolve, reject) => {
      if (!signal) {
        return;
      }
      abortListener = () => {
        const reason = signal.reason ?? new Error('Operation aborted');
        reject(reason);
        controller.abort(reason);
      };
      signal.addEventListener('abort', abortListener, { once: true });
    });

    return await Promise.race([operation(controller.signal), timeout, aborted]);
  } finally {
    cleanup();
  }
}
