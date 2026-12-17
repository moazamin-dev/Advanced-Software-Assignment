/**
 * Wallet ledger boundary. Payment code records money movements here instead
 * of mutating balances; the wallet module owns the ledger-derived balances.
 */

export type WalletLedgerEntryType =
  | 'HOLD'
  | 'CAPTURE'
  | 'RELEASE'
  | 'COMMISSION';

export interface WalletLedgerEntry {
  readonly paymentRef: string;
  readonly walletId?: string;
  readonly type: WalletLedgerEntryType;
  readonly amount: string;
  readonly currency: 'EGP';
  readonly agentId?: string;
}

export interface WalletLedgerPort {
  post(entry: WalletLedgerEntry): Promise<void>;
}
