import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'wallets' })
export class WalletEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'account_id', type: 'bigint', unique: true })
  accountId!: string;

  @Column({ name: 'currency', type: 'varchar', length: 3, default: 'EGP' })
  currency!: 'EGP';

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
