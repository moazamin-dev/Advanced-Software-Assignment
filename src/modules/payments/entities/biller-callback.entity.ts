import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('biller_callbacks')
export class BillerCallbackEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'payment_ref', type: 'varchar', length: 64, unique: true })
  paymentRef!: string;

  @Column({ name: 'biller_code', type: 'varchar', length: 30 })
  billerCode!: string;

  @Column({ name: 'callback_status', type: 'varchar', length: 20 })
  callbackStatus!: string;

  @Column({ name: 'signature_valid', type: 'boolean' })
  signatureValid!: boolean;

  @Column({ name: 'raw_payload', type: 'text', nullable: true })
  rawPayload!: string | null;

  @Column({ name: 'received_at', type: 'timestamp' })
  receivedAt!: Date;
}
