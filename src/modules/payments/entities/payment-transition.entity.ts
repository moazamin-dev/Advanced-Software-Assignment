import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { PaymentState } from '../state/payment-state';

/** Append-only transition log. actor_id is an additive extension to the ERD record. */
@Entity('payment_transitions')
export class PaymentTransitionEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'payment_id', type: 'bigint' })
  paymentId!: string;

  @Column({ name: 'from_state', type: 'varchar', length: 20, nullable: true })
  fromState!: PaymentState | null;

  @Column({ name: 'to_state', type: 'varchar', length: 20 })
  toState!: PaymentState;

  @Column({ name: 'trigger_source', type: 'varchar', length: 100 })
  triggerSource!: string;

  @Column({ name: 'actor_id', type: 'varchar', length: 64, nullable: true })
  actorId!: string | null;

  @Column({ name: 'occurred_at', type: 'timestamp' })
  occurredAt!: Date;
}
