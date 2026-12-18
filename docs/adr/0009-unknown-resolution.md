# ADR-0009: Resolve UNKNOWN through requery and settlement

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

When a live biller times out, PayLink does not know whether the bill was paid.
Money is held and the outcome must be settled without double-charging or
double-refunding.

## Decision

Entering `UNKNOWN` persists three re-query attempts (1, 5 and 15 minutes) in
`requery_schedules`. The worker queries the biller and applies the same state
machine: `COMPLETED` captures the hold, `FAILED` releases it and refunds,
`UNKNOWN` leaves it pending. Independently, settlement files imported through
`ReconciliationService` resolve leftover `UNKNOWN` payments by business date,
and every mismatch is written to `reconciliation_discrepancies` rather than
silently changing a completed payment.

## Consequences

- Two independent resolution paths (active query + settlement) converge on the
  same transitions and ledger postings.
- A payment absent from a valid settlement file is treated as not received by
  the biller and refunded.
- Late/duplicate callbacks are deduplicated and cannot double-post ledger rows
  (unique idempotency keys per payment entry type).
- Unresolved items stay visible to operators instead of being auto-guessed.
