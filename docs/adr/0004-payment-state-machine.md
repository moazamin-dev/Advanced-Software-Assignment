# ADR-0004: Strict eight-state payment machine

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

Biller calls can succeed, refuse, time out or return garbage. Treating a
timeout as a refusal would refund money the biller may already have taken.

## Decision

Every payment has exactly one state:
`INITIATED -> FUNDS_HELD -> SENT_TO_BILLER -> {COMPLETED, FAILED, UNKNOWN}`,
`FAILED -> REFUNDED`, `INITIATED -> REJECTED`. `UNKNOWN` may only become
`COMPLETED` or `FAILED` (then `REFUNDED`) - never refund directly. Transitions
are validated in `payment-state.ts` and persisted with their trigger and actor.

## Consequences

- A timeout keeps the hold and schedules re-queries; it never releases funds.
- Late biller answers are reconciled against the persisted state, not applied
  blindly.
- Illegal edges fail fast in tests and at runtime.
- `REFUNDED` is reachable only through `FAILED`, so every refund has a reason.
