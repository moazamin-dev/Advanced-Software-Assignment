import { IdempotencyKeyEntity } from '../../idempotency/entities/idempotency-key.entity';

/**
 * Re-export canonical IdempotencyKeyEntity so payment and API idempotency share
 * one TypeORM mapping on the composite (actor_id, endpoint, idem_key) table.
 */
export { IdempotencyKeyEntity };
