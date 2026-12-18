# Quality analysis

## Coupling and cohesion

- **Good:** modules talk through ports and tokens (`src/common/contracts`),
  biller protocols are behind `BillerAdapter`, and the payment core
  (`PaymentOrchestrator`) has no framework or database dependency - it is a
  pure class over nine narrow gates, which is why it is testable without Nest.
- **Good:** money (`Money`), time (`cairoBusinessDate`), state machine and
  idempotency are small, single-purpose units with their own specs.
- **Weak spot:** some TypeORM persistence classes (payment store, idempotency
  gate, requery gate) mix mapping and SQL, and are only exercised through thin
  unit mocks. They are the highest-risk untested code and a good target for
  Testcontainers-based integration tests.

## SOLID

- **SRP:** controllers delegate; services own rules; repositories own SQL.
- **OCP:** a new biller is an adapter + registry/config entry (`HC-4` proves
  the payment code is untouched).
- **LSP:** `ScriptedBillerAdapter` / `HangingBillerAdapter` substitute for real
  adapters in facade tests without special cases.
- **ISP:** gate interfaces are intentionally small (`QuoteGate`, `WalletGate`,
  ...) instead of one god port.
- **DIP:** the orchestration depends on symbols, and modules bind concrete
  providers with `useExisting`.

## Deliberate trade-offs

| Trade-off | Why | Cost |
|---|---|---|
| PostgreSQL polling instead of a broker | Correctness first; no message loss | Up to 5 s reaction latency |
| Append-only ledger + derived balances | Auditability, no drift | Sum queries; needs indexes |
| Strict `UNKNOWN -> COMPLETED/FAILED` only | Never refund money the biller may have taken | Manual/settlement resolution needed |
| Composite idempotency stored in the DB | Survives restarts | Retention/cleanup work |
| Single deployable | One transaction across contexts | One blast radius |

## Code smells / follow-ups

- Bootstrap and DI wiring (`app.module.ts`, `worker.module.ts`) are mostly
  uncovered by unit tests; the Compose smoke test is their real test.
- `reconciliation.service.ts` is large (parse + apply + ledger posting). It is
  covered for the main branches but would benefit from splitting parsing from
  application.
- `console-notification.provider.ts` is a development placeholder; production
  must inject a real `NOTIFICATION_PROVIDER`.
- `AGENT.md` and README need to be kept in sync with the architecture at each
  change (the living-log rule).

## Security review notes

- JWT guard + role decorators on every non-public route; `@Public()` is
  explicit and documented in OpenAPI.
- Callback endpoint verifies raw-body HMAC with constant-time comparison and
  audits failures.
- Passwords use scrypt with per-password salt; tokens are versioned for
  revocation.
- Validation whitelists DTO fields (`forbidNonWhitelisted`), SQL uses
  parameterised queries, and XML parsing disables entity expansion (XXE).
- Secrets come from `.env` (never committed); `.env.example` documents them.
