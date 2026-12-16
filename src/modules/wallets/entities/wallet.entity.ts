import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Wallet identity only. Balances are always derived from immutable ledger_entries. */
@Entity('wallets')
export class WalletEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'account_id', type: 'bigint', unique: true })
  accountId!: string;

  @Column({ type: 'varchar', length: 3, default: 'EGP' })
  currency!: 'EGP';

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
