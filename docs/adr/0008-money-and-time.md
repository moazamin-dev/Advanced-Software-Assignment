# ADR-0008: Exact decimal money and Cairo business dates

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

IEEE-754 floats lose cents (`0.1 + 0.2`), and "today" depends on the timezone
used for daily limits, reports and settlement files.

## Decision

Money is a `decimal.js`-backed value object (`Money`) rounded `HALF_UP` to two
decimals at the boundaries; amounts cross HTTP and the database as strings.
JavaScript `number` is never used for money. Timestamps are stored in UTC, and
any business-day decision (daily limits, reports, settlement matching) uses
`Africa/Cairo` via `cairoBusinessDate`.

## Consequences

- Totals are exact and comparable as strings.
- Every DTO/response documents EGP decimal strings.
- Cairo has had DST changes; the timezone database, not a fixed offset, is the
  reference.
- Minor-unit conversions at biller boundaries are explicit and tested
  (`egp-minor-units`).
