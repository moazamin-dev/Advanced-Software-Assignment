# ADR-0002: PostgreSQL is the source of truth; Redis is transport

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

Re-query schedules and notification retries must survive a Redis restart, and
the ledger must never depend on a cache. At the same time, the worker needs a
cheap way to be woken for due work.

## Decision

All durable state (payments, transitions, ledger entries, `requery_schedules`,
`notifications`, settlement files, discrepancies) lives in PostgreSQL. Redis is
used only as a wake-up/queue hint (`paylink:requery:due`,
`paylink:notifications:due`). The worker rebuilds those structures from
PostgreSQL on startup and whenever it is unsure.

## Consequences

- Flushing Redis loses no money-relevant state; the next worker tick rebuilds.
- The worker can poll PostgreSQL directly if Redis is unavailable.
- Two stores must be kept conceptually separate: no business decision reads
  Redis.
- Redis is configured with AOF and `noeviction` to avoid silently dropping
  hints, but correctness does not rely on that.
