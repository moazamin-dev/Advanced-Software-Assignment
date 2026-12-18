# ADR-0005: Composite idempotency keys for money-moving requests

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

Clients retry on timeouts. A retry must not create a second payment, and reuse
of the same key with a different payload must not silently return the old
answer.

## Decision

An idempotency record is identified by the composite
`(actorId, endpoint, key)` and stores a hash of the canonical request payload
and the final response. First request reserves the key (`IN_FLIGHT`), later
identical requests replay the stored response, and a different payload for the
same key is a `409` conflict. Payment creation, top-ups and callbacks all use
the same principle (callback dedupe is by payment reference).

## Consequences

- Retries are safe by construction and replay is observable (`cached: true`).
- The key must be supplied by the client (`Idempotency-Key` header) or derived
  from a stable body field.
- Records need retention/cleanup; expired keys are removed by the idempotency
  worker or migration policy.
- Concurrent duplicates rely on the unique constraint, not on a read-then-write
  race.

See also: hard-case tests `test/unit/hard-cases/payment-hard-cases.spec.ts`.
