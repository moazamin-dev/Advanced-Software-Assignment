# Event-driven evolution

Current design (stage 0) is deliberately simple: state changes are written to
PostgreSQL in one transaction, and reactions run from scheduled workers that
read the database. Events are already shaped as facts, just not transported.

## Current flow

```
POST /payments
  └─ PaymentOrchestrator (one transaction per side effect)
       ├─ ledger entries (append-only)
       ├─ payment_transitions (from, to, trigger, actor)
       ├─ requery_schedules (1/5/15 min)
       └─ notifications (PENDING rows)

Worker (5 s tick)
  ├─ requery.worker  -> BillerFacade.queryStatus -> resolve UNKNOWN
  ├─ notifications   -> provider (SMS/PUSH) with retry/backoff
  └─ redis hints     -> rebuilt from PG on startup
```

Latency is bounded by the tick, retries are due-time columns, and a crash is
recovered by reading PostgreSQL again. Duplicates are prevented by unique
idempotency keys.

## Implemented event transport (Dec 2026)

`EventBus` (`src/modules/worker/event-bus.ts`) publishes three facts to the
`paylink:events` Redis Stream:

| Event | Producer | Meaning |
| --- | --- | --- |
| `notification.due` | `NotificationsService` (after enqueue) | Outcome rows were persisted and delivery is due. |
| `payment.requery.due` | `WorkerModule` (after a tick processed work) | Re-query work was advanced. |
| `reconciliation.imported` | `ReconciliationService` (after import) | A settlement file was applied or flagged. |

`RedisModule` provides/exports the bus globally. Redis is transport-only:
`notifications`, `requery_schedules` and `settlement_files` in PostgreSQL remain
the durable source of truth, and the worker rebuilds its Redis hints from them on
startup. Publishing is best-effort and never affects payment state. The outbox
table and consumer groups described in Stages 1-2 remain the next step for
replayable, at-least-once consumption.

## Why events

- Consumers (notifications, reporting, fraud, settlement) should not each poll.
- Adding a consumer should not add queries to the payment path.
- A broker gives backpressure, fan-out and a replayable log.

## Staged plan

**Stage 1 - transactional outbox (no broker).**
Add `outbox_events(id, aggregate_type, aggregate_id, event_type, payload_json,
occurred_at, published_at)`. Every state change inserts its event in the same
transaction. A relay reads unpublished rows; a worker dispatches them to
in-process handlers. Nothing is lost if the process dies: the row is still
unpublished.

**Stage 2 - Redis Streams as transport.**
The relay `XADD`s to `paylink:events` and consumer groups process it. Redis is
allowed here because it only transports; the outbox remains the durable log.
`XACK` happens after the handler commits, so at-least-once delivery holds.

**Stage 3 - external broker.**
If volume or multi-service needs justify it, swap the relay target for Kafka /
RabbitMQ. Producers and consumers keep the same event contracts, so business
code does not change.

## Invariants for every stage

1. **At-least-once, never exactly-once.** Consumers are idempotent: notification
   dedupe keys, callback payment-reference uniqueness, ledger idempotency keys.
2. **Ordering only per aggregate.** Payment events carry `paymentRef`; consumers
   that need order use one key, not global order.
3. **The ledger is the truth.** Events describe what happened; they never
   replace ledger rows or payment state.
4. **Poison messages go to a DLQ** after retries, visible to operators.
5. **Replay is safe.** Re-processing an old event must be a no-op.

## What not to do

- Do not publish events before the database commit (phantom events).
- Do not make Redis the only copy of a pending event.
- Do not let a notification failure roll back a payment (already enforced).
