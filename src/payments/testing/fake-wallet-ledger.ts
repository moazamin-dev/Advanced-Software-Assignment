import {
  WalletLedgerEntry,
  WalletLedgerPort,
} from '../../wallets/wallet-ledger.port';

/** Records wallet movements so tests can assert holds, captures, releases. */
export class FakeWalletLedger implements WalletLedgerPort {
  readonly entries: WalletLedgerEntry[] = [];

  async post(entry: WalletLedgerEntry): Promise<void> {
    this.entries.push(entry);
  }

  types(): string[] {
    return this.entries.map((entry) => entry.type);
  }
}
