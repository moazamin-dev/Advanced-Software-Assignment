import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BillerEntity } from './biller.entity';
import { AccountEntity } from '../../accounts/entities/account.entity';

@Entity('bill_quotes')
export class BillQuoteEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'customer_id', type: 'bigint' })
  customerId!: string;

  @ManyToOne(() => AccountEntity)
  @JoinColumn({ name: 'customer_id' })
  customer!: AccountEntity;

  @Column({ name: 'biller_id', type: 'bigint' })
  billerId!: string;

  @ManyToOne(() => BillerEntity, (biller) => biller.quotes)
  @JoinColumn({ name: 'biller_id' })
  biller!: BillerEntity;

  @Column({ name: 'subscriber_identifier', type: 'varchar', length: 100 })
  subscriberIdentifier!: string;

  @Column({ name: 'bill_amount', type: 'decimal', precision: 19, scale: 2 })
  billAmount!: string;

  @Column({ name: 'quoted_fee', type: 'decimal', precision: 19, scale: 2 })
  quotedFee!: string;

  @Column({ type: 'varchar', length: 3, default: 'EGP' })
  currency!: string;

  @Column({ name: 'expires_at', type: 'timestamp' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
