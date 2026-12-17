import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'idempotency_keys' })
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
  status!: 'IN_PROGRESS' | 'COMPLETED';

  @Column({ name: 'response_code', type: 'int', nullable: true })
  responseCode!: number | null;

  @Column({ name: 'response_body', type: 'text', nullable: true })
  responseBody!: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;
}
