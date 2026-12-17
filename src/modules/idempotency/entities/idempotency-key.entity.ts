import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { IdempotencyStatus as PaymentIdempotencyStatus } from '../../payments/idempotency/idempotency';

/** Union of API-gate idempotency states and payment orchestration result states. */
export type IdempotencyKeyStatus = PaymentIdempotencyStatus | 'IN_PROGRESS';

/**
 * Canonical composite idempotency record for both auth/API gates and payment orchestration.
 * Uniqueness scope: (actor_id, endpoint, idem_key), 24h TTL enforced by expires_at.
 */
@Entity({ name: 'idempotency_keys' })
@Index('uq_idempotency_actor_endpoint_key', ['actorId', 'endpoint', 'idemKey'], { unique: true })
export class IdempotencyKeyEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'actor_id', type: 'bigint' })
  actorId!: string;

  @Column({ name: 'endpoint', type: 'varchar', length: 100 })
  endpoint!: string;

  @Column({ name: 'idem_key', type: 'varchar', length: 128 })
  idemKey!: string;

  @Column({ name: 'request_hash', type: 'varchar', length: 128 })
  requestHash!: string;

  @Column({ name: 'status', type: 'varchar', length: 20 })
  status!: IdempotencyKeyStatus;

  @Column({ name: 'response_code', type: 'int', nullable: true })
  responseCode!: number | null;

  @Column({ name: 'response_body', type: 'text', nullable: true })
  responseBody!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;
}
