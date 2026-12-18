# ADR-0003: Append-only ledger with database-enforced immutability

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

A wallet balance that is updated in place can drift from its history and hides
bugs. A payments product also needs a tamper-evident audit trail.

## Decision

Wallet balances are never stored as a mutable number. Every hold, capture,
release and commission is an immutable `ledger_entries` row, and a balance is
`SUM(amount)` per wallet and bucket (`AVAILABLE`, `HELD`). PostgreSQL triggers
reject `UPDATE` and `DELETE` on the ledger (and audit log). Corrections are new
compensating entries.

## Consequences

- Balance is always derivable and reconcilable against the ledger.
- Concurrency safety needs row locks on the wallet plus reading the derived
  sum inside the same transaction (proven by the concurrent-hold test).
- The table grows forever; archival/partitioning is an operational follow-up,
  not a correctness concern.
- Any direct SQL fix is impossible by design; operators post correcting entries.
