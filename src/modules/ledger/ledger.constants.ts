import { AuditAction, LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';

export const REFERENCE_PREFIX = {
  payment: 'payment:',
  topup: 'topup:',
  transfer: 'transfer:',
} as const;

export const LEDGER_AUDIT_ACTION: Record<LedgerEntryType, string> = {
  [LedgerEntryType.TOP_UP]: AuditAction.ledgerTopUp,
  [LedgerEntryType.HOLD]: AuditAction.ledgerHold,
  [LedgerEntryType.RELEASE]: AuditAction.ledgerRelease,
  [LedgerEntryType.CAPTURE]: AuditAction.ledgerCapture,
  [LedgerEntryType.COMMISSION]: AuditAction.ledgerCommission,
};

export interface PostingLegSpec {
  bucket: LedgerBucket;
  sign: 1 | -1;
}

export const LEDGER_SIGN_MATRIX: Record<
  Exclude<LedgerEntryType, LedgerEntryType.TOP_UP>,
  PostingLegSpec[]
> = {
  [LedgerEntryType.HOLD]: [
    { bucket: LedgerBucket.AVAILABLE, sign: -1 },
    { bucket: LedgerBucket.HELD, sign: 1 },
  ],
  [LedgerEntryType.RELEASE]: [
    { bucket: LedgerBucket.HELD, sign: -1 },
    { bucket: LedgerBucket.AVAILABLE, sign: 1 },
  ],
  [LedgerEntryType.CAPTURE]: [{ bucket: LedgerBucket.HELD, sign: -1 }],
  [LedgerEntryType.COMMISSION]: [{ bucket: LedgerBucket.AVAILABLE, sign: 1 }],
};
