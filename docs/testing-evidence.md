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

## Full-stack integration / E2E evidence

`test/e2e/hard-cases.e2e.spec.ts` (opt-in, `npm run test:e2e`) exercises the same
hard cases over HTTP against the running Compose stack (API + worker +
PostgreSQL + Redis + mock billers/SMS), not mocks:

- HC-1 12 s biller timeout -> `UNKNOWN`/`FUNDS_HELD`, held funds increase
- HC-2 AquaCo refusal -> `REFUNDED`, hold released
- HC-3 identical idempotency replay -> same `paymentRef`, `cached: true`
- HC-4 admin adds a biller -> visible in `GET /catalog/billers`
- HC-5 concurrent payments on one wallet -> exactly one accepted, no negative balance
- HC-6 SMS gateway outage -> 4 attempts then `UNDELIVERED`; after recovery -> `SENT`
- HC-7 conflicting callback deduped without state change; async callback applied once
- HC-8 settlement amount mismatch -> discrepancy flagged, completed payment untouched
- HC-9 re-uploaded settlement file -> `duplicate: true`, no-op

The runner starts the stack, runs migrations, bootstraps the admin, then runs the
suite; output is saved to `docs/e2e-results.txt`.

## Load and resilience notes

- **Load:** `npm run test:load` (`scripts/load-test.js`) is dependency-free and
  measures `/health`, `GET /wallets/me` and `POST /quotes` under `LOAD_VUS`
  concurrency for `LOAD_DURATION_SECONDS`, with p95 and error-rate thresholds
  (`LOAD_P95_LIMIT_MS`, `LOAD_ERROR_LIMIT_PCT`) and per-step p50/p95/p99.
  `LOAD_PAYMENTS=true` adds real quote-to-payment writes. Results are written to
  `docs/load-test-results.json`. Wallet rows remain the contention point by
  design; watch `DB_POOL_MAX` and lock waits when raising concurrency.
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
npm run test:e2e     # requires Docker + the Compose stack
npm run test:load    # requires a running API
```
