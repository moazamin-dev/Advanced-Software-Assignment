# PayLink - Phase 2 Final Report

**Course:** CS352 Advanced Software Engineering, Cairo University (FCAI)  
**Team:** Moaz Amin Mahmoud (leader), Hossam Hatem Abd Al-Gamel, Nour Al-Din Mohamed, Zyad Reda Kamal  
**TA:** Mennat Allah Mamdouh - **Framework:** Node.js 22 + NestJS + PostgreSQL 16 + Redis 7  
**Document:** final system report (architecture, patterns, tests, pipeline, AI lessons) with the Phase 2 AI prompt log. The Phase 1 requirements pack is `docs/Report.md`; the deployment comparison is `docs/deployment-comparison.md`.

---

## 1. Executive summary

PayLink is a bill-payment and wallet backend for Egypt. A customer (or an agent acting for a customer) tops up a wallet, inquires about a bill, and pays it through one of four biller protocols while the platform holds funds, charges a fee, and keeps an immutable ledger. The system is a modular monolith deployed with Docker Compose, tested by Jest (55 suites / 317 tests) and a full-stack E2E suite, and deployed locally with a health-gated script that rolls back the API image on failure.

The Phase 2 change request (ElectroCo API v2: renamed fields, piasters, signed requests) was absorbed inside the ElectroCo integration folder plus configuration; no payment, ledger, fee, fraud or reconciliation file changed.

## 2. Architecture overview

**Style:** modular monolith with hexagonal boundaries inside each module. Controllers delegate to services; services depend on narrow ports (symbols in `src/common/contracts/ports.ts`) bound to TypeORM adapters with `useExisting`. The pure payment core (`PaymentOrchestrator`) has no framework or database dependency and is tested without Nest.

| Module | Responsibility | Key location |
|---|---|---|
| Accounts and Wallet | accounts, verification, wallets, top-ups | `src/modules/{accounts,wallets}` |
| Ledger | append-only entries, derived balances, holds | `src/modules/ledger` |
| Biller Catalog | billers, services, input fields, promotions | `src/modules/{catalog,billing}` |
| Payment Processing | 8-state lifecycle, idempotency, orchestration | `src/modules/payments` |
| Biller Integration | one adapter per protocol, timeout, facade | `src/biller-integration` |
| Fees and Commissions | fixed / percentage / tiered strategies | `src/modules/billing/fees` |
| Fraud Checks | chain of account, velocity, limits | `src/modules/fraud` |
| Notifications | persisted SMS/push queue with retries | `src/modules/notifications` |
| Reconciliation | settlement import, discrepancies, daily totals | `src/modules/reconciliation` |
| Auth and Audit | JWT/RBAC, append-only audit log | `src/modules/{auth,audit}` |

**Runtime (Docker Compose):** API (`:3000`), worker (same image, `WORKER_ENABLED=true`), PostgreSQL (source of truth), Redis (delivery hints and event transport only), mock billers ElectroCo/AquaCo/TopUpNet/NetCo and a mock SMS gateway.

**Data ownership:** PostgreSQL owns money state (`ledger_entries`, `payments`, `requery_schedules`, `notifications`, `settlement_files`). Redis may be flushed at any time: the worker rebuilds its hints from PostgreSQL on startup. This is recorded in ADR-0002 and ADR-0011.

**Event-driven evolution (Notifications + Reconciliation):** the three facts `notification.due`, `payment.requery.due` and `reconciliation.imported` are published by an `EventBus` to the `paylink:events` Redis Stream. Consumers stay idempotent because the durable rows (notification dedupe keys, callback payment references, settlement file hashes) are the real guard. The staged plan toward a transactional outbox, consumer groups and an external broker is in `docs/event-driven-evolution.md`; ADR-0011 records the alternatives (in-process events, Redis Streams, RabbitMQ/Kafka).

**Security:** global JWT guard with explicit `@Public()` routes, role decorators, scrypt password hashing, validated DTOs (`forbidNonWhitelisted`), parameterised SQL, raw-body HMAC-SHA256 verification for TopUpNet callbacks with constant-time comparison, and XML parsing with entity expansion disabled.

## 3. Payment flow and invariants

1. Quote: biller inquiry through the facade, fee strategy, 7-day quote.
2. Payment: fraud chain -> hold (two ledger entries) -> biller call under the 10 s live timeout -> capture, fail/release, or `UNKNOWN`.
3. `UNKNOWN` funds stay held; the worker re-queries at 1/5/15 minutes, then reconciliation (callback or settlement file) resolves it.

Invariants: balances are sums of ledger entries (never overwritten); no `UNKNOWN -> REFUNDED` edge; a duplicate idempotency key replays the stored result; a completed payment is final; a biller timeout is never treated as a refusal.

## 4. Pattern catalogue (5 required)

| Pattern | Role | Where |
|---|---|---|
| Adapter | hides REST/JSON, SOAP/XML, async and batch protocols | `src/biller-integration/providers/*/*.adapter.ts` |
| Factory / Registry | resolves the adapter by biller code without conditionals | `src/biller-integration/registry/biller-adapter.registry.ts` |
| Strategy | fixed, percentage and tiered fee rules | `src/modules/billing/fees/fee-strategy.ts` |
| State | legal payment transitions and final states | `src/modules/payments/state/payment-state.ts` |
| Chain of Responsibility | ordered fraud checks, first rejection wins | `src/modules/fraud/fraud-check.ts` |

Value objects (`Money`) and Observer-style event publishing are used as well, but the five above are the required set. Snippets below are condensed; the linked files are the final code.

### 4.1 Adapter

**Problem:** four billers speak different protocols; the payment domain must not know any of them.

**Before (naive):** a `switch (billerCode)` inside the payment service that builds each HTTP request and parses each response inline.

**AI prompt:** "Refactor biller communication behind one interface so adding a biller touches only the integration module." **Answer:** proposed a `BillerAdapter` interface with one class per provider, but also put the 10 s timeout inside every adapter.

**Critique:** duplicating the timeout invites one biller to forget it; the timeout belongs to the shared facade. The AI also wanted response mapping in the orchestrator, which would leak protocol details back into the domain. Both suggestions were rejected.

**Final:**

```ts
export interface BillerAdapter {
  readonly billerCode: BillerCode;
  inquire(request: BillInquiryRequest): Promise<BillQuote>;
  pay(request: BillerPaymentRequest): Promise<BillerResult>;
  queryStatus(billerReference: string): Promise<BillerResult>;
}
// BillerFacade: one timeout policy for every live biller
return withTimeout(call, { timeoutMs: this.requestTimeoutMs, createTimeoutError: ... });
```

### 4.2 Factory / Registry

**Problem:** choose the right adapter by biller code as the catalog grows.

**Before (naive):** `if (code === 'ELECTROCO') return new ElectroCoAdapter(...)` in the module.

**AI prompt:** "Replace the conditional with a factory." **Answer:** a `switch` factory.

**Critique:** a switch still changes for every new biller (open/closed violation). The team kept the factory idea but replaced the switch with a registry fed by the module's adapter provider list, so a new biller is a provider entry plus config.

**Final:**

```ts
register(adapter: BillerAdapter): void {
  if (this.adaptersByCode.has(adapter.billerCode)) throw new DuplicateBillerAdapterError(adapter.billerCode);
  this.adaptersByCode.set(adapter.billerCode, adapter);
}
get(billerCode: BillerCode): BillerAdapter {
  const adapter = this.adaptersByCode.get(billerCode);
  if (!adapter) throw new BillerAdapterNotFoundError(billerCode);
  return adapter;
}
```

### 4.3 Strategy

**Problem:** fees are fixed (electricity/water), percentage with a minimum (mobile) or tiered (internet), plus a promotion that can make the fee zero.

**Before (naive):** one `calculateFee(type, amount)` with nested `if`s and rounding at the caller.

**AI prompt:** "Refactor the fee calculation into strategies without changing the money rules." **Answer:** three strategy classes, but one branch used a JavaScript `number` multiplication before formatting.

**Critique:** floating point breaks the exact-money requirement; rounding must happen in `Money`, once. The team rejected that branch, kept `Money` everywhere, and added an exhaustive `never` default so a new fee type fails at compile time.

**Final:**

```ts
export interface FeeStrategy { readonly type: FeeStrategyType; calculate(principal: Money): Money; }
export class PercentageFeeStrategy implements FeeStrategy {
  calculate(principal: Money): Money {
    const raw = principal.multiply(this.rate).roundToCents();
    return Money.max(raw, this.minimumFee);
  }
}
```

### 4.4 State

**Problem:** eight lifecycle states with exactly nine legal transitions; no `UNKNOWN -> REFUNDED`; final states are terminal.

**Before (naive):** string comparisons (`if (payment.state !== 'COMPLETED')`) spread over the service, with ledger effects mixed into the checks.

**AI prompt:** "Model the payment lifecycle with the State pattern." **Answer:** eight state classes, each with `hold/complete/fail/refund` methods that also wrote ledger rows.

**Critique:** state classes performing ledger side effects would make money movement untestable without a database. The team kept the State idea as a pure transition table, put side effects back in the orchestrator, and made the transition log immutable.

**Final:**

```ts
export const LEGAL_PAYMENT_TRANSITIONS: Readonly<Record<PaymentState, readonly PaymentState[]>> = {
  [PaymentState.UNKNOWN]: [PaymentState.COMPLETED, PaymentState.FAILED],
  [PaymentState.FAILED]: [PaymentState.REFUNDED],
  [PaymentState.COMPLETED]: [], [PaymentState.REJECTED]: [], [PaymentState.REFUNDED]: [], ...
};
export function assertLegalPaymentTransition(from: PaymentFromState, to: PaymentState): void {
  if (!isLegalPaymentTransition(from, to)) throw new IllegalPaymentTransitionError(from, to);
}
```

### 4.5 Chain of Responsibility

**Problem:** fraud checks run in a fixed order (account status, velocity, single-payment limits, daily limit) and the first rejection decides the response.

**Before (naive):** one long `if` block in the payment service that returns different error shapes.

**AI prompt:** "Turn the fraud checks into a chain of handlers." **Answer:** handlers that `throw` on rejection, with the daily limit before the single-payment check.

**Critique:** throwing loses the structured rejection fields (code, remaining allowance, block expiry) and the order contradicted the requirement that single-payment bounds are checked before daily limits. The team changed handlers to return a `FraudDecision` and fixed the order.

**Final:**

```ts
export class FraudCheckChain {
  evaluate(context: FraudContext): FraudDecision {
    for (const handler of this.handlers) {
      const decision = handler.handle(context);
      if (decision.decision === 'REJECTED') return decision;
    }
    return approve();
  }
}
```

## 5. Tests and coverage

**Unit/integration:** `npm test -- --ci --coverage --runInBand` -> 55 suites, 317 tests passing. Jest thresholds (unchanged from Phase 1): statements 70, lines 70, branches 45, functions 60; achieved 70.61% statements, 72.02% lines, 50.60% branches, 65.70% functions. The domain gate `npm run coverage:domain` reports 78.93% statements / 79.75% lines over 89 domain files (threshold 70%).

**Hard cases (automated unit test + full-stack E2E):** `npm run test:e2e` runs 9/9 passing against the running Compose stack (evidence: `docs/e2e-results.txt`).

| Brief hard case | Unit test | E2E test |
|---|---|---|
| 1. duplicate payment request | HC-3 | HC-3 |
| 2. 12 s ElectroCo timeout -> Unknown, funds held | HC-1 | HC-1 |
| 3. AquaCo refusal -> Failed, release, SMS | HC-2 | HC-2 |
| 4. two concurrent payments, one affordable | HC-5 | HC-5 |
| 5. SMS provider down at completion | HC-6 | HC-6 |
| 6. duplicate TopUpNet success callback | HC-7 | HC-7 |
| 7. settlement file disagrees with records | HC-8/HC-9 | HC-8/HC-9 |
| 8. add a new biller without touching other modules | HC-4 | HC-4 |

**Load/performance:** `npm run test:load` (10 virtual users, 20 s, no payment writes) measured 380 rps with 0% errors; p95 was 10.3 ms for `/health`, 31.0 ms for `GET /wallets/me` and 65.5 ms for `POST /quotes` (evidence: `docs/load-test-results.json`). Wallet rows are the designed contention point for payment writes.

## 6. Pipeline and local deployment

**CI (`.github/workflows/ci.yml`), on every push/PR:** checkout -> create CI `.env` -> `npm ci` -> lint -> build -> tests with coverage -> domain coverage gate -> upload coverage artifact -> build the production image -> `docker compose config` -> start the full stack with `--wait` -> smoke test API and mock billers -> logs on failure -> tear down.

**Local deployment (`scripts/deploy-local.sh`, Compose on the team laptop):** records the running API image as `paylink-api:local-rollback`, builds API/worker/migration images, starts PostgreSQL/Redis, applies migrations, restarts the API and worker, waits for `GET /health`, and restores the recorded image on any failure. Rollback is documented in `docs/deployment.md`. Verified evidence (`docs/deploy-local-evidence.md`): a healthy deploy tagged `paylink-api:local-d3a89ab`, then a forced health-gate failure that restored `paylink-api:local-rollback` and left the API healthy.

## 7. Change request: ElectroCo API v2

ElectroCo v2 changed field names, moved amounts to piasters and requires HMAC-signed requests. **Exact changed files:**

| File | Change |
|---|---|
| `src/biller-integration/providers/electroco/electroco.contract.ts` | v2 wire types, paths, biller code |
| `src/biller-integration/providers/electroco/electroco.client.ts` | v2 endpoints + `X-ElectroCo-Timestamp` / `X-ElectroCo-Signature` |
| `src/biller-integration/providers/electroco/electroco.mapper.ts` | piasters -> EGP, refusal vs indeterminate |
| `src/biller-integration/providers/electroco/electroco.adapter.ts` | `BillerAdapter` over the v2 client |
| `src/biller-integration/providers/electroco/electroco.adapter.spec.ts` | v2 fixtures: inquiry, pay, status, timeout, HTTP errors, malformed JSON |
| `src/biller-integration/testing/fixtures/electroco.fixtures.ts` | v2 wire fixtures |
| `src/config/configuration.ts`, `src/config/env.validation.ts`, `src/app.module.ts` | `ELECTROCO_BASE_URL` / `ELECTROCO_HMAC_SECRET` wiring (configuration) |

**Proof of isolation:** searching `electroco` in non-test payment, ledger, fee, quote, fraud and reconciliation code returns no matches. The ElectroCo adapter suite has 17 passing tests. Full evidence: `docs/electroco-v2-proof.md`.

## 8. Lessons about AI

The prompt log has 14 entries: 8 from Phase 1 and 6 from Phase 2 (`docs/prompt-log.md`). All 6 Phase 2 suggestions were corrected or rejected before merge.

**Where AI helped:** generating the first version of boilerplate (DTOs, Swagger decorators, test scaffolding, PlantUML), naming patterns, and drafting documentation sections. It was fastest when the prompt gave the exact file, constraint and expected output format.

**Where AI failed:** it optimised for "looks plausible" over verified facts. Examples from the Phase 2 log:

- it assumed environment variables exported in Git Bash reach native `node.exe` on Windows - they do not, so the E2E suite silently skipped until values were passed through a file;
- it assumed a synchronous `COMPLETED` payment enqueues an SMS - notifications are enqueued by the callback/reconciliation paths, so the E2E case was rewritten around a TopUpNet callback;
- it blamed an adapter timeout for an AquaCo 503 when the mock simply served a different URL path;
- it kept OTP in registration and read `payerId` from the request body, both of which the team rejected in favour of the authenticated principal and direct registration;
- its production build "verification" missed that the image emitted `dist/src/main.js` and that a root `tsbuildinfo` was copied into the Docker context.

**Conclusion:** AI is a strong draft generator and a weak verifier. Every AI claim in this project was checked by running the code, a test or a grep - the same discipline the course asks for at the individual discussion.

## 9. Limitations and next steps

- FR-27 (refund of a completed payment) stays deferred so `COMPLETED` remains final.
- NetCo batch result ingestion and a real SMS/push provider remain integration points; the console provider is the default and an HTTP SMS provider is used when `SMS_GATEWAY_URL` is set.
- The event evolution is at "Redis Streams transport with PostgreSQL as source of truth"; a transactional outbox and consumer groups are the documented next stage.

## Appendix A: Reproduce

```bash
npm run setup                      # clean clone: writes .env with generated secrets
npm run stack:up                   # migrations + full Compose stack with health wait
npm test -- --ci --coverage --runInBand
npm run coverage:domain
npm run test:e2e                   # full-stack hard cases (Docker required)
npm run test:load                  # load test against the running API
npm run lint && npm run build
```

## Appendix B: Phase 2 AI Prompt Log

Phase 2 entries use the same table format as Phase 1. Each was reviewed, reproduced and corrected before merge; the verdicts below are the honest outcome.

| Date | Author | Stage | Tool and model | Prompt | Summary of answer | Verdict (accepted, fixed, rejected) and why |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-18 | Team (DevOps) | Build / deploy | OpenCode (SubQ Savant 1.4) | "Make the production image usable by the migrate service and the local deploy script." | Kept the existing `tsconfig.build.json` and only checked that `npm run build` worked on the host. | **Fixed.** The image emitted `dist/src/main.js`, so the migrate container failed with "Unable to open file /app/dist/database/data-source.js". Added `rootDir: ./src` + `include`, then found a root `tsconfig.build.tsbuildinfo` was copied into the Docker context and made `tsc` skip emit; moved it under `dist/` and ignored it in `.gitignore`/`.dockerignore`. |
| 2026-12-18 | Team (QA) | Testing | OpenCode (SubQ Savant 1.4) | "Add a full-stack E2E suite for all 8 hard cases against the running Compose stack." | First suite exported variables from Git Bash and expected a synchronous `COMPLETED` payment to enqueue an SMS. | **Fixed.** Exported variables do not reach native `node.exe` on Windows, so the suite silently skipped; values now pass through `.e2e.env`. Notifications are enqueued by callback/reconciliation paths, so HC-6 now uses a TopUpNet callback. |
| 2026-12-18 | Team (QA) | Testing | OpenCode (SubQ Savant 1.4) | "AQUACO quotes return 503 against the mock; is it the 10 s timeout?" | Suggested checking the adapter timeout and the SOAP envelope. | **Fixed.** The timeout was a red herring: the mock only served `POST /wsdl` while the client posts `/AquaCoService`. The mock now accepts any POST path for AquaCo. |
| 2026-12-18 | Team (Payments) | Implementation | OpenCode (SubQ Savant 1.4) | "Wire the payer into `POST /payments`." | Read `payerId` from the request body and pass it to the orchestrator. | **Rejected.** The payer must be the authenticated principal, otherwise a customer could pay from another wallet. Removed `payerId` from the DTO and derive it from the actor. |
| 2026-12-18 | Team (Auth) | Implementation | OpenCode (SubQ Savant 1.4) | "Keep registration on the OTP challenge flow." | Kept the OTP challenge/verify steps in registration. | **Rejected.** The Phase 2 decision was to remove OTP; registration now creates the account, credential, wallet and tokens directly. |
| 2026-12-18 | Team (Architecture) | Architecture | OpenCode (SubQ Savant 1.4) | "Is PostgreSQL plus Redis hints enough for the required event-driven evolution of Notifications and Reconciliation?" | Said the existing worker polling already made the design event-driven. | **Fixed.** Polling is not event transport. Added an `EventBus` publishing `notification.due`, `payment.requery.due` and `reconciliation.imported` to the `paylink:events` Redis Stream, while PostgreSQL stays the source of truth (ADR-0011). |

**Phase 2 totals:** 6 entries, all 6 corrected or rejected before merge. Combined with Phase 1, the prompt log has 14 entries (see `docs/prompt-log.md` for the full Phase 1 + Phase 2 log).
