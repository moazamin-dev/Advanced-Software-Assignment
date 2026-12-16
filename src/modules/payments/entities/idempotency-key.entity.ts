import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { IdempotencyStatus } from '../idempotency/idempotency';

@Entity('idempotency_keys')
@Index('uq_idempotency_scope', ['actorId', 'endpoint', 'key'], { unique: true })
export class IdempotencyKeyEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'actor_id', type: 'bigint' })
  actorId!: string;

  @Column({ type: 'varchar', length: 100 })
  endpoint!: string;

  @Column({ name: 'idem_key', type: 'varchar', length: 128 })
  key!: string;

  @Column({ name: 'request_hash', type: 'varchar', length: 128 })
  requestHash!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: IdempotencyStatus;

  @Column({ name: 'response_code', type: 'int', nullable: true })
  responseCode!: number | null;

  @Column({ name: 'response_body', type: 'text', nullable: true })
  responseBody!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;

  @Column({ name: 'expires_at', type: 'timestamp' })
  expiresAt!: Date;
}
