# ADR-0011: Evolve toward events without breaking the ledger

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

Notifications, re-queries, reconciliation and reports already react to payment
facts, but they currently run as scheduled workers reading PostgreSQL. A broker
would reduce latency and decouple consumers - at the cost of new failure modes
(duplicates, ordering, lost messages).

## Decision

Keep PostgreSQL as the durable log for now. Model side effects as
"facts + reactions" (payment transitions, notification rows, requery rows) and
add a transactional outbox when a real broker is introduced. Consumers must be
idempotent because delivery will be at-least-once.

## Consequences

- Today: a 5 s worker tick bounds latency; correctness never depends on it.
- Tomorrow: an outbox row is written in the same transaction as the state
  change, and a relay publishes it to the broker.
- Redis currently carries only wake-up hints; it can later carry streams
  without changing business code.
- Duplicate deliveries are handled by the same dedupe keys already used for
  callbacks and notifications.

Details and migration stages: `docs/event-driven-evolution.md`.
