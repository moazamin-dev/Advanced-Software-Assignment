import {
  BillQuote,
  BillerAdapter,
  BillerCode,
  BillerResult,
} from '../../contracts';

/**
 * Test double whose promises never settle, used to prove timeout isolation.
 * It never keeps the event loop alive by itself; the caller's timeout does.
 */
export class HangingBillerAdapter implements BillerAdapter {
  readonly calls: string[] = [];

  constructor(readonly billerCode: BillerCode = 'HANGING') {}

  inquire(): Promise<BillQuote> {
    this.calls.push('inquire');
    return new Promise<BillQuote>(() => undefined);
  }

  pay(): Promise<BillerResult> {
    this.calls.push('pay');
    return new Promise<BillerResult>(() => undefined);
  }

  queryStatus(): Promise<BillerResult> {
    this.calls.push('queryStatus');
    return new Promise<BillerResult>(() => undefined);
  }
}
