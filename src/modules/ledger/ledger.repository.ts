import { Injectable } from '@nestjs/common';
import { Money } from '../../common/money/money';
import { PaymentUnitOfWork } from '../payments/persistence/payment-unit-of-work';
import { BalanceBucket, LedgerEntryEntity, LedgerEntryType } from './entities/ledger-entry.entity';

export interface NewLedgerEntry {
  readonly walletId: string;
  readonly paymentId?: string | null;
  readonly entryType: LedgerEntryType;
  readonly bucket: BalanceBucket;
  readonly amount: Money;
  readonly referenceCode?: string | null;
}

/**
 * Append-only ledger repository. There is intentionally no update/delete API.
 * The database also rejects UPDATE/DELETE through triggers.
 */
@Injectable()
export class LedgerRepository {
  constructor(private readonly unitOfWork: PaymentUnitOfWork) {}

  async append(entries: readonly NewLedgerEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.unitOfWork.manager.getRepository(LedgerEntryEntity).insert(
      entries.map((entry) => ({
        walletId: entry.walletId,
        paymentId: entry.paymentId ?? null,
        entryType: entry.entryType,
        bucket: entry.bucket,
        amount: entry.amount.roundToCents().toString(),
        currency: 'EGP' as const,
        referenceCode: entry.referenceCode ?? null,
      })),
    );
  }

  /** Available/held balances are derived only from immutable ledger rows. */
  async sumByBucket(walletId: string, bucket: BalanceBucket): Promise<Money> {
    const rows = await this.unitOfWork.manager.query(
      `SELECT COALESCE(SUM(amount), 0)::text AS total
         FROM ledger_entries
        WHERE wallet_id = $1 AND bucket = $2 AND currency = 'EGP'`,
      [walletId, bucket],
    );
    return Money.parse(String(rows?.[0]?.total ?? '0'));
  }
}
