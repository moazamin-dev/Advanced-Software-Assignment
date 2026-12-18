# ElectroCo API v2 change proof

**Scenario:** ElectroCo replaces its API with v2 (REST/JSON, HMAC-signed
requests, amounts in piasters, new status vocabulary). PayLink must absorb the
change without touching the payment domain.

## What changed (provider scope)

| File | Change |
|---|---|
| `src/biller-integration/providers/electroco/electroco.contract.ts` | v2 wire types, path constants, biller code |
| `src/biller-integration/providers/electroco/electroco.client.ts` | v2 endpoints + `X-ElectroCo-Timestamp` / `X-ElectroCo-Signature` signing |
| `src/biller-integration/providers/electroco/electroco.mapper.ts` | v2 response mapping: piasters -> EGP, explicit refusal vs indeterminate |
| `src/biller-integration/providers/electroco/electroco.adapter.ts` | implements `BillerAdapter` on top of the v2 client |
| `src/biller-integration/providers/electroco/electroco.adapter.spec.ts` | v2 fixtures: inquiry, pay, status, timeout, HTTP errors, malformed JSON |
| `src/biller-integration/testing/fixtures/electroco.fixtures.ts` | v2 wire fixtures |
| `src/config/configuration.ts`, `src/config/env.validation.ts`, `src/app.module.ts` | `ELECTROCO_BASE_URL` / `ELECTROCO_HMAC_SECRET` configuration wiring |

## What did not change

Verified from the repository, not assumed:

```
$ rg -n -i "electroco" src/modules/payments src/modules/ledger src/modules/billing/fees \
    src/modules/billing/quotes src/modules/fraud src/modules/reconciliation --glob '!*.spec.ts'
NO MATCHES in non-test core payment/ledger/fee/fraud/reconciliation code
```

The payment orchestrator, 8-state machine, ledger/wallet gate, fee strategies,
fraud rules and reconciliation contain no ElectroCo import or branch. The only
other references are the seeded catalog row, the legacy stub adapter used as a
fallback, and tests that use `ELECTROCO` as a sample biller code.

## Isolation mechanism

`BillerAdapter` (inquire/pay/queryStatus) -> `BillerAdapterRegistry` ->
`BillerFacade` -> `AdapterBillerPaymentGateway` -> `PaymentOrchestrator`.
ElectroCo details stop at the adapter; the facade applies the shared 10 s
timeout and maps indeterminate outcomes to `UNKNOWN` for every live biller.

## End-to-end proof

Adapter-level (real client + mapper + SOAP/JSON handling over a fake HTTP
transport):

```
$ npm test -- --ci --runInBand src/biller-integration/providers/electroco/electroco.adapter.spec.ts
Test Suites: 1 passed, 1 total
Tests:       17 passed, 17 total
```

Covered end to end: inquiry maps `billAmountPiasters` to exact EGP; payment
sends the verbatim PayLink reference and piaster amount and maps
`CONFIRMED`/business error; status maps `CONFIRMED`/`REFUSED`/`PENDING`;
a 10 s timeout and HTTP 401/403/500/503 and malformed JSON become
`INDETERMINATE` (`UNKNOWN`), never a refusal; each invocation makes exactly one
outbound HTTP call.

Domain-level: `test/unit/hard-cases/payment-hard-cases.spec.ts` HC-1 drives an
ElectroCo-shaped adapter through the facade, maps the timeout to the domain
`TIMEOUT` trigger, and asserts `UNKNOWN`, funds still held, and 1/5/15 minute
re-queries.

## Conclusion

A v2 change is a provider-folder + configuration change. The blast radius is
enforced by the adapter boundary and confirmed by the grep above; the end-to-end
behaviour is pinned by the adapter suite and the hard-case suite.
