# Testing evidence and TDD summary

Test runner: Jest + ts-jest, `npm test -- --ci --coverage --runInBand`.
Coverage thresholds are enforced in `jest.config.js` (statements 70, lines 70,
branches 45, functions 60) and the domain gate `scripts/coverage-domain.js`
(statements and lines >= 70 for money/payments/billing/fraud/notifications/
reconciliation/biller-integration).

## TDD cycle evidence

Each red -> green cycle is visible in the test names and in what they pin down:

| Cycle | Red (failing expectation first) | Green (minimum code) | Refactor |
|---|---|---|---|
| Timeout is not a refusal | A hanging adapter must return `UNKNOWN` after the timeout, not throw | `withTimeout` + `BillerFacade` mapping | Shared timeout policy, timer cleanup |
| No double payment | Same idempotency key + payload replays; different payload conflicts | `evaluateIdempotency` + composite key record | Gate interfaces separated from TypeORM |
| Refund path | Refusal must release the hold and notify, ending `REFUNDED` | State transitions `FAILED -> REFUNDED` | Ledger release as compensating entries |
| Concurrent holds | Two holds on 100 EGP cannot both succeed | Wallet row lock + derived balance check | Append-only repository |
| Settlement mismatch | A completed payment with a wrong settled amount must not change | Discrepancy row instead of update | Summary counters per import |
| Duplicate callback | Second callback is a no-op | Unique callback per payment reference | Conflict discrepancy for final states |

## Hard-case suite

`test/unit/hard-cases/` covers:

- 12 s biller timeout -> `UNKNOWN`, funds held, 1/5/15 minute re-queries
- AquaCo refusal -> `FAILED -> REFUNDED`, release, failure notification
- duplicate payment -> cached replay, no second biller call
- adding a biller -> adapter + config only, facade and orchestrator unchanged
- concurrent holds -> ledger-derived balance never negative
- SMS provider down -> retry with backoff, then `UNDELIVERED`, no exception
- conflicting TopUpNet callback -> deduped, flagged, final state untouched
- settlement amount mismatch -> flagged, completed payment untouched
- duplicate settlement file -> no-op

## Load and resilience notes

- **Load:** the payment path is one bounded biller call (10 s live timeout)
  plus short transactions. The `--runInBand` suite is not a load test; for
  capacity use `k6` against `POST /quotes` + `POST /payments` with distinct
  subscribers and watch p95 latency, DB pool saturation (`DB_POOL_MAX`) and
  lock waits. Wallet rows are the contention point by design.
- **Resilience:** Redis loss is safe (hints are rebuilt from PostgreSQL);
  biller timeout keeps funds held; SMS failure never changes payment state;
  duplicate callbacks and settlement files are no-ops; settlement mismatches
  are recorded, not applied.
- **Recovery:** pending re-queries and notifications are in PostgreSQL, so a
  worker crash loses at most one tick. Migrations are expand/contract and
  rollback swaps the image only.

## Reproduce

```
npm test -- --ci --coverage --runInBand
npm run coverage:domain
```
