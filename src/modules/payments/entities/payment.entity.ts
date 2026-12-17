import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { PaymentState } from '../state/payment-state';

@Entity('payments')
export class PaymentEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'payment_ref', type: 'varchar', length: 64, unique: true })
  paymentRef!: string;

  @Column({ name: 'quote_id', type: 'bigint', nullable: true })
  quoteId!: string | null;

  @Column({ name: 'customer_id', type: 'bigint' })
  customerId!: string;

  @Column({ name: 'payer_wallet_id', type: 'bigint' })
  payerWalletId!: string;

  @Column({ name: 'agent_id', type: 'bigint', nullable: true })
  agentId!: string | null;

  @Column({ name: 'biller_id', type: 'bigint' })
  billerId!: string;

  @Column({ name: 'subscriber_identifier', type: 'varchar', length: 100 })
  subscriberIdentifier!: string;

  @Column({ name: 'principal_amount', type: 'decimal', precision: 19, scale: 2 })
  principalAmount!: string;

  @Column({ name: 'service_fee', type: 'decimal', precision: 19, scale: 2 })
  serviceFee!: string;

  @Column({ name: 'total_amount', type: 'decimal', precision: 19, scale: 2 })
  totalAmount!: string;

  @Column({ name: 'commission_amount', type: 'decimal', precision: 19, scale: 2, default: '0.00' })
  commissionAmount!: string;

  @Column({ type: 'varchar', length: 3, default: 'EGP' })
  currency!: 'EGP';

  @Column({ type: 'varchar', length: 20 })
  state!: PaymentState;

  @Column({ name: 'biller_reference', type: 'varchar', length: 100, nullable: true })
  billerReference!: string | null;

  @Column({ name: 'failure_reason', type: 'varchar', length: 255, nullable: true })
  failureReason!: string | null;

  @Column({ name: 'cairo_business_date', type: 'date' })
  cairoBusinessDate!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;

  @Column({ name: 'finalized_at', type: 'timestamp', nullable: true })
  finalizedAt!: Date | null;
}
