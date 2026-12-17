import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { LedgerBucket, LedgerEntryType } from '../../../common/contracts/enums';
import { decimalTransformer } from '../../../common/money/decimal.transformer';

/**
 * Append-only ledger row. `payment_id` is the additive #28 link to payments;
 * `idempotency_key` participates in the canonical ledger posting uniqueness constraint.
 */
@Entity({ name: 'ledger_entries' })
export class LedgerEntryEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'wallet_id', type: 'bigint' })
  walletId!: string;

  @Column({ name: 'payment_id', type: 'bigint', nullable: true })
  paymentId!: string | null;

  @Column({ name: 'entry_type', type: 'varchar', length: 20 })
  entryType!: LedgerEntryType;

  @Column({ name: 'bucket', type: 'varchar', length: 10 })
  bucket!: LedgerBucket;

  @Column({
    name: 'amount',
    type: 'decimal',
    precision: 19,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount!: string;

  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'EGP' })
  currency!: 'EGP';

  @Column({ name: 'reference_code', type: 'varchar', length: 100 })
  referenceCode!: string;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 128 })
  idempotencyKey!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
