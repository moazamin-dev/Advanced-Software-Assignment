import {
  BillQuote,
  BillerAdapter,
  BillerCode,
  BillerPaymentRequest,
  BillerResult,
} from '../../contracts';
import { toMinorUnits } from '../../shared/money/egp-minor-units';
import { generateNetCoBatch } from './netco-csv.generator';
import {
  isNetCoBatchEnabled,
  NETCO_BILLER_CODE,
  NetCoBatchDisabledError,
  NetCoBatchEntry,
  NetCoBatchUnsupportedError,
} from './netco.contract';

/** Storage for payments waiting for the daily NetCo upload. */
export interface NetCoBatchStore {
  append(entry: NetCoBatchEntry): void;
  list(): readonly NetCoBatchEntry[];
}

export class InMemoryNetCoBatchStore implements NetCoBatchStore {
  private readonly entries: NetCoBatchEntry[];

  constructor(entries: readonly NetCoBatchEntry[] = []) {
    this.entries = [...entries];
  }

  append(entry: NetCoBatchEntry): void {
    this.entries.push(entry);
  }

  list(): readonly NetCoBatchEntry[] {
    return [...this.entries];
  }
}

export interface NetCoBatchAdapterOptions {
  readonly enabled?: boolean;
  readonly store?: NetCoBatchStore;
  readonly now?: () => Date;
}

/**
 * Optional NetCo batch adapter. Submissions are queued for the daily CSV
 * upload and stay PENDING; this adapter never makes an HTTP call, starts the
 * 10 s live timeout, or schedules a live re-query.
 */
export class NetCoBatchAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = NETCO_BILLER_CODE;

  private readonly enabled: boolean;
  private readonly store: NetCoBatchStore;
  private readonly now: () => Date;

  constructor(options: NetCoBatchAdapterOptions = {}) {
    this.enabled = options.enabled ?? isNetCoBatchEnabled();
    this.store = options.store ?? new InMemoryNetCoBatchStore();
    this.now = options.now ?? (() => new Date());
  }

  /** False hides NetCo from selectable billers and rejects its operations. */
  isEnabled(): boolean {
    return this.enabled;
  }

  async inquire(): Promise<BillQuote> {
    this.assertEnabled();
    throw new NetCoBatchUnsupportedError('inquiry');
  }

  async pay(request: BillerPaymentRequest): Promise<BillerResult> {
    this.assertEnabled();

    this.store.append({
      paylinkReference: request.paymentRef,
      quoteId: request.quoteId,
      subscriberIdentifier: request.subscriberIdentifier,
      amountPiasters: toMinorUnits(request.amount),
      currency: request.currency,
      createdAt: this.now().toISOString(),
    });

    return { outcome: 'UNKNOWN', message: 'PENDING' };
  }

  async queryStatus(billerReference: string): Promise<BillerResult> {
    this.assertEnabled();
    return {
      outcome: 'UNKNOWN',
      message: 'PENDING',
      rawResponse: { paylinkReference: billerReference },
    };
  }

  /** Serializes every queued entry into the daily upload file. */
  buildBatchFile(): string {
    this.assertEnabled();
    return generateNetCoBatch(this.store.list());
  }

  private assertEnabled(): void {
    if (!this.enabled) {
      throw new NetCoBatchDisabledError();
    }
  }
}
