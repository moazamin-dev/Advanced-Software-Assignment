import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type LedgerEntryType = 'TOP_UP' | 'HOLD' | 'RELEASE' | 'CAPTURE' | 'COMMISSION';
export type BalanceBucket = 'AVAILABLE' | 'HELD';

/** Append-only. Corrections are new reversing entries, never updates/deletes. */
@Entity('ledger_entries')
export class LedgerEntryEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'wallet_id', type: 'bigint' })
  walletId!: string;

  @Column({ name: 'payment_id', type: 'bigint', nullable: true })
  paymentId!: string | null;

  @Column({ name: 'entry_type', type: 'varchar', length: 20 })
  entryType!: LedgerEntryType;

  @Column({ type: 'varchar', length: 10 })
  bucket!: BalanceBucket;

  @Column({ type: 'decimal', precision: 19, scale: 2 })
  amount!: string;

  @Column({ type: 'varchar', length: 3, default: 'EGP' })
  currency!: 'EGP';

  @Column({ name: 'reference_code', type: 'varchar', length: 100, nullable: true })
  referenceCode!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
