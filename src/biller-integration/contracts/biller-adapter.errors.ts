/** Base class for every error raised at the biller integration boundary. */
export class BillerIntegrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** No adapter is registered for the requested biller code. */
export class BillerAdapterNotFoundError extends BillerIntegrationError {
  constructor(readonly billerCode: string) {
    super(`No biller adapter is registered for biller "${billerCode}"`);
  }
}

/** Two adapters tried to claim the same biller code. */
export class DuplicateBillerAdapterError extends BillerIntegrationError {
  constructor(readonly billerCode: string) {
    super(`A biller adapter is already registered for biller "${billerCode}"`);
  }
}

/** A biller call exceeded the configured timeout. */
export class BillerTimeoutError extends BillerIntegrationError {
  constructor(
    readonly billerCode: string,
    readonly operation: string,
    readonly timeoutMs: number,
  ) {
    super(
      `Biller "${billerCode}" did not answer ${operation} within ${timeoutMs} ms`,
    );
  }
}
