# AGENT.md - PayLink Architectural Source of Truth

> ## AGENT MAINTENANCE RULE (MANDATORY - READ BEFORE ANY TASK)
>
> **Before finishing any task that modifies system architecture, adds/removes dependencies, alters APIs or database schemas, changes directory structure, or updates core workflows, you MUST update `AGENT.md` to reflect those changes and append a brief entry to the [Changelog](#8-changelog--living-architecture-log).**
>
> This applies to **you and every future agent**. Do not leave `AGENT.md` out of sync with the codebase. If a change makes a statement in this file false, fix it in the same task. Architectural change without an `AGENT.md` update is an incomplete task.

**Repository state as of 2026-12-18:** branch `moaz` with the merged auth/accounts/wallets/ledger/catalog/admin/system-config/support/biller-integration/mock stack, the Issue #27 billing slice (FR-7/FR-8/FR-16), Issue #28 payment orchestration/persistence, and the Phase 2 runtime slice: real `src/biller-integration/` adapters wired into payments, the TopUpNet HMAC callback endpoint, notification/re-query/reconciliation workers whose durable state is in PostgreSQL (Redis is only a wake-up hint), and settlement reconciliation. The runtime HTTP API exposes the merged controller surface listed in §1.3 plus Swagger UI at `/docs` and the OpenAPI JSON at `/docs-json` (committed spec `docs/openapi.json`: 39 paths / 42 operations). Remaining gaps and target-only pieces are tracked in §2.4.

**Source-of-truth precedence:** `docs/requirements.md` (business rules / acceptance criteria) -> `docs/design/*.puml` (target structure) -> `src/` (what actually runs today). When claims conflict, follow the higher source for intent, describe actual behavior from `src/`, and log the conflict in §2.4.

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture & Data Flow](#2-architecture--data-flow)
3. [Directory & Module Map](#3-directory--module-map)
4. [Core Workflows & State Management](#4-core-workflows--state-management)
5. [Conventions & Guardrails](#5-conventions--guardrails)
6. [Build, Run, Test, Deploy](#6-build-run-test-deploy)
7. [Fragile Areas & Do-Not-Touch Rules](#7-fragile-areas--do-not-touch-rules)
8. [Changelog / Living Architecture Log](#8-changelog--living-architecture-log)

---

## 1. System Overview

### 1.1 Purpose

PayLink is an Egyptian bill-payment and digital-wallet backend. Customers and agents pay utility bills from an EGP wallet; money must be exact, auditable and resilient under load. Reference: `docs/requirements.md` and `docs/Report.md`.

**Billers / formats:**

| Biller | Domain | Integration | Notes |
|---|---|---|---|
| ElectroCo | Electricity | REST/JSON v2 (signed, piasters) | 10 s live timeout |
| AquaCo | Water | SOAP/XML | 10 s live timeout |
| TopUpNet | Mobile top-up | Async REST/JSON + HMAC callbacks | 10 s live timeout; only callback biller |
| NetCo | Internet | Daily CSV batch (optional `NETCO_BATCH_ENABLED`) | No live timeout; stays `FundsHeld` until batch result |

**Fixed non-negotiable rules:** 40% agent commission on `Completed`, 10-second live biller timeout, velocity >5 distinct `Initiated` requests / 60 s -> 10-minute block, re-query at 1/5/15 minutes, notification 1 initial + 3 retries, immutable ledger/audit, `Unknown` never auto-refunded, exact EGP `HALF_UP` 2 dp, Cairo (`Africa/Cairo`) business dates.

### 1.2 Tech Stack

| Layer | Technology | Evidence |
|---|---|---|
| Runtime | Node.js >=22, TypeScript 5.6 | `package.json`, `tsconfig.json` |
| Framework | NestJS 10 + `@nestjs/config`, `@nestjs/jwt`, `@nestjs/typeorm` | `package.json` |
| Persistence | PostgreSQL 16 + TypeORM 0.3 / `pg` 8 | `src/database/`, migrations |
| Money / XML | `decimal.js` + exact `Money` value object; `fast-xml-parser` | `src/common/money/`, `src/biller-integration/` |
| Validation | `class-validator`/`class-transformer` DTOs + global `ValidationPipe`; env validation (custom `validateEnv` + legacy Joi schema) | `src/config/env.validation.ts`, `src/main.ts` |
| API docs | `@nestjs/swagger` + `swagger-ui-express`: UI `/docs`, JSON `/docs-json`, generator `openapi:generate` | `src/main.ts`, `src/common/swagger/`, `scripts/generate-openapi.ts`, `docs/openapi.json` |
| Queue/Redis | Redis 7 in Compose with `ioredis`; transport/wake-up hints only, durable schedules/notifications live in PostgreSQL | `src/modules/worker/`, `docker-compose.yaml` |
| Tests | Jest 30 + ts-jest (`roots: src + test/unit`, coverage over runtime TS, thresholds 70/70/45/60 enforced) | `jest.config.js`, `scripts/coverage-domain.js` |
| Containers/CI | Docker multi-stage, Compose, GitHub Actions + self-hosted local deploy | `Dockerfile`, `.github/workflows/`, `scripts/deploy-local.sh` |

**Money:** EGP only, `DECIMAL(19,2)` in DB, bigint fixed-scale `Money` plus `decimal.js` transformer, rounding `HALF_UP`, never floating point. Both the #27/#28 API (`Money.parse/of/add/subtract/multiply/roundToCents/min/max/toCents`) and the main Decimal-facing API (`Money.from/add/sub/mul/pct/eq/gt/gte/lt/lte/negated/isZero/isNegative`) are supported.

### 1.3 Current Implementation Reality

| Area | State | Evidence |
|---|---|---|
| HTTP API | `GET /`, `GET /health`; auth `POST /auth/registration/otp`, `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`; accounts `POST/GET /accounts/me/verification-request`, `PATCH /accounts/:id/verification`, admin verification `GET /admin/verification-requests`, `POST /admin/verification-requests/:id/approve|decline`; wallet `GET /wallets/me`, `GET /wallets/me/history`, `POST /topups/card`, `POST /topups/agent-cash`; catalog `GET /catalog/billers`, admin catalog/promotion CRUD `/admin/...`; config/reports `GET/PATCH /admin/config/:key`, `GET /admin/reports/daily-totals`; support `GET /support/payments/:reference`, `POST /support/accounts/:id/block|unblock`; audit `GET /audit-logs`; billing `GET /billers`, `POST /quotes`; payments `POST /payments`; callbacks `POST /callbacks/topupnet` (public, HMAC); reconciliation `POST /reconciliation/settlements/:billerCode`, `POST /reconciliation/batches/:billerCode`, `POST /reconciliation/batches/:billerCode/results` (ADMIN/FINANCE_ANALYST; NetCo aliases kept); docs `GET /docs` (Swagger UI), `GET /docs-json` (OpenAPI 3.0) | `src/**/**/*.controller.ts`, `src/main.ts` |
| Bootstrap | Nest app with `ConfigModule` global (`configuration`, `validateEnv`), raw body enabled for callback HMAC, shutdown hooks, CORS for local UI origins (`localhost`/`127.0.0.1` any port plus optional comma-separated `CORS_ORIGINS`; methods `GET, POST, PATCH, PUT, OPTIONS`; headers `Content-Type, Authorization, Idempotency-Key`), global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`, custom ValidationError), `HttpExceptionFilter`, `SerializationInterceptor`, Swagger setup; listens on `API_PORT`/`port` default 3000 at `0.0.0.0` | `src/main.ts`, `src/app.module.ts` |
| Demo UI (`ui/`) | Dependency-free static SPA (plain HTML/CSS/JS, no build step, lint/test excluded). Screens: Login/Register (self-registration is CUSTOMER-only; AGENT/staff roles log in), Account/token countdown with auto-refresh via `POST /auth/refresh`, Wallet & Ledger (balances, card top-up, agent-cash top-up for AGENT, paginated history), Bill Inquiry (public `/catalog/billers` + `/billers`, dynamic input fields, `POST /quotes`), Pay Bill (`POST /payments` with editable auto-generated `Idempotency-Key`, explicit 200/202/422/409 handling, replay same key, local recent list), Payment Timeline (authoritative `GET /support/payments/:reference` for SUPPORT; non-SUPPORT roles see only their last POST response with an explicit note — no customer GET/list endpoint exists), Support & Admin (lookup + block/unblock for SUPPORT, settlement CSV import for ADMIN/FINANCE_ANALYST, audit logs for ADMIN/AUDITOR, daily totals + biller catalog CRUD, runtime config editing and verification-request review for ADMIN, batch payment upload/result import for ADMIN/FINANCE_ANALYST), and a **separate Company Portal page** (`ui/company.html` + `company.js` + `company.css`, served at `/company.html` and `/company`; linked from the SPA nav, Account and the Pay Bill result as `company.html?ref=<paymentRef>`; legacy `#/biller` redirects there). On that page the user chooses the company they work for (companies seeded from `GET /catalog/billers`, re-syncable, or added by name + biller code, stored in localStorage), sees only that company's requests (recent `POST /payments` entries whose biller code matches), and accepts/declines one by sending a signed TopUpNet callback through `ui/serve.js` `POST /__sim/callback` (HMAC secret read server-side only). Demo biller simulator, not production. API errors are surfaced verbatim. `npm run ui` serves `ui/` on `http://localhost:5173` (`UI_PORT`, `UI_HOST`); API base defaults to `http://localhost:3000` (`ui/config.js`, override on login/account screen, stored in localStorage) | `ui/`, `package.json` (`ui` script), `src/main.ts` |
| Modules | `DatabaseModule`, `AuditModule`, `AccountsModule`, `LedgerModule`, `IdempotencyModule`, `WalletsModule`, `AuthModule`, `CatalogModule`, `SystemConfigModule`, `SupportModule`, `NotificationsModule`, `ReconciliationModule`, `CallbacksModule`, `WorkerModule`, `RedisModule`, `BillerIntegrationModule.forRootAsync()`, `BillingModule`, `PaymentsModule` | `src/app.module.ts` |
| Auth/RBAC | Real OTP registration, scrypt password hashing, JWT access/refresh tokens with revocation, role guards; `TODO(auth)` markers remain only for legacy billing/payments placeholder actor/customer resolution | `src/modules/auth/`, `src/common/security/`, `src/modules/payments/`, `src/modules/billing/` |
| Biller adapters | Two integration layers coexist: `src/biller-integration/` protocol adapters (ElectroCo signed REST, AquaCo SOAP, TopUpNet async REST, NetCo CSV) behind `BillerIntegrationModule`, plus legacy `src/integrations/billers/` factory + deterministic stubs used by Issue #27/#28 billing/payments (NetCo batch-safe) | `src/biller-integration/`, `src/integrations/billers/` |
| Persistence | TypeORM entities for all implemented modules, migrations under `src/database/migrations/`; `synchronize: false`; ledger/audit append-only triggers; wallet balances derived only from ledger | `src/database/typeorm.config.ts`, migrations |
| Mock billers | Compose services `mock-electroco`, `mock-aquaco`, `mock-topupnet`, `mock-netco` backed by `docker/mocks/billers/server.js` | `docker-compose.yaml`, `docker-compose.prod.yaml` |
| Background workers | `WorkerModule` runs a 5 s tick (enabled by `WORKER_ENABLED=true`, started by `src/worker.ts`): re-query schedules, notification retries, expired velocity-block release; Redis `paylink:requery:due` / `paylink:notifications:due` are hints rebuilt from PostgreSQL | `src/modules/worker/`, `src/worker.ts` |
| Tests | 54 suites / 317 tests passing (`--ci --coverage --runInBand`); coverage 70.67% statements / 50.64% branches / 66.03% functions / 72.01% lines (Jest thresholds 70/70/45/60); domain gate 78.92% statements / 79.75% lines over 88 files | `jest.config.js`, `scripts/coverage-domain.js`, `src/**/*.spec.ts`, `test/unit/**` |

---

## 2. Architecture & Data Flow

### 2.1 Diagram Index

| Diagram | File | Purpose |
|---|---|---|
| Comprehensive architecture | `docs/design/Architecture Diagram.puml` | 5 styles + external systems + PG boundary |
| Styles & responsibilities | `docs/design/Architectural Styles & Module Responsibilities.puml` | Style-to-component mapping |
| Runtime component/data flow | `docs/design/Runtime Component Relations & Data Flow.puml` | Runtime flows |
| Domain class model | `docs/design/domain-class.puml` | Entities, handlers, adapters, strategies |
| ER database | `docs/design/er-database.puml` | Relational schema + invariants |
| Pay-bill / refund sequences | `docs/design/sequence-pay-bill.puml`, `sequence-refund.puml` | Flows and atomicity |
| Payment state machine | `docs/design/state-payment.puml` | 8 states, legal transitions, final states |
| Use cases | `docs/design/use-case.puml` | Actors and UC packages |

### 2.2 Architectural Styles (synthesized)

1. **Web Services / edge** - stateless REST controllers, guards, validation, serialization.
2. **Pipe-and-Filter** - fail-fast validation, pre-payment checks, webhook verification, reconciliation pipelines.
3. **Layered (N-tier)** - Controller -> Domain/Orchestration -> Repository, ACID transactions with row locks, ledger-derived balances.
4. **Event-Based / Plug-in** - `BillerAdapter` isolation boundary; protocol details stay in biller-integration module/config.
5. **Messaging** - durable queues/timers for re-query, velocity unblock, notification retries; state lives in PostgreSQL so Redis is transient.

### 2.3 Service Boundaries & Invariants

- **Biller isolation:** adding/changing a biller touches only biller integration + config, not accounts/wallet/payment/fraud/ledger/notification modules.
- **PostgreSQL source of truth:** ledger, audit, idempotency, timers/schedules, runtime config live in PG.
- **Transaction boundary:** `PaymentUnitOfWork` shares one `EntityManager` across payment ports so payment rows, transitions, ledger entries and audit records commit atomically. Main modules use `SerializableTransactionRunner` (`TRANSACTION_RUNNER`) with serialization retry.
- **Ledger invariant:** `wallets` has no balance columns; balances are `SUM(ledger_entries.amount)` per bucket. Repositories expose append/list/sum only; PostgreSQL triggers reject ledger/audit UPDATE/DELETE.
- **Final states:** `Completed`, `Rejected`, `Refunded` are immutable; `Failed` is transient.
- **Unknown:** funds stay held; no `Unknown -> Refunded` transition; resolution via requery/callback/settlement only.
- **Idempotency:** composite `(actor_id, endpoint, idem_key)` with 24h TTL; replay returns cached result, mismatch/in-flight -> `409`. Payment orchestration also stores payment-result statuses (`IN_FLIGHT`, `FAILED`, `UNKNOWN`, `REJECTED`, `REFUNDED`, `FUNDS_HELD`, `COMPLETED`) while auth/API idempotency uses `IN_PROGRESS`/`COMPLETED` on the same table.

### 2.4 Diagram <-> Code Discrepancies

| # | Discrepancy | Evidence | Agent guidance |
|---|---|---|---|
| D1 | Diagrams describe the full target; runtime now implements the merged domain plus background workers, the TopUpNet callback, settlement reconciliation and the NetCo batch upload/result flow | `docs/design/*.puml` vs `src/` | Treat diagrams as target. Remaining target-only piece: real SMS/push provider (console provider is the default). |
| D2 | Dependencies installed: Nest config/JWT/TypeORM/Swagger, validation, `decimal.js`, `fast-xml-parser`, `dotenv`, `joi`, `ioredis` | `package.json` | Keep `package.json`, lockfile, `node_modules` and imports in sync. No external broker/queue client yet; Redis is transport only. |
| D3 | Real TypeORM migrations exist for all implemented modules; Compose migration wrapper also remains | `src/database/migrations/`, `scripts/run-migrations.js` | Keep migrations backward compatible (expand/contract) and idempotent where they share tables across slices. |
| D4 | Implemented tables: `accounts`, `wallets`, `ledger_entries`, `audit_logs`, `otp_challenges`, `auth_credentials`, `refresh_tokens`, `idempotency_keys`, `billers`, `biller_services`, `biller_input_fields`, `promotions`, `system_configurations`, payment-side `payments`, `payment_transitions`, `requery_schedules`, `biller_callbacks`, `bill_quotes`, `verification_requests`, plus `notifications`, `settlement_files`, `reconciliation_discrepancies` | `src/database/migrations/` | Preserve append-only constraints and canonical columns. `FR-27` automated refunds beyond the release/refund flow remain target-only. |
| D5 | NFR-11 mock billers present in Compose as biller-named `mock-*` services | `docker-compose.yaml`, `docker-compose.prod.yaml`, `docker/mocks/billers/server.js` | Keep mock services confined to Compose; production integration code stays in `src/biller-integration/`. |
| D6 | Protocol conflict in diagrams; requirements authoritative: AquaCo SOAP/XML, ElectroCo v2 signed REST/piasters, TopUpNet async REST, NetCo CSV | `docs/design/use-case.puml` vs architecture docs | Follow requirements and `src/biller-integration/` contracts. |
| D7 | Startup secret validation implemented via `ConfigModule.validate` + `validateEnv`; legacy Joi `envValidationSchema` retained for compatibility tests | `src/config/env.validation.ts`, `src/app.module.ts` | Never log secret values; `CHANGE_ME`/missing required secrets fail fast. |
| D8 | Auth/RBAC/JWT is implemented for main modules; legacy billing/payment placeholders still use `TODO(auth)` actor/customer IDs | `src/modules/auth/`, `src/modules/billing/`, `src/modules/payments/` | Use authenticated principal where available; complete placeholder migration without breaking existing endpoints/tests. |
| D9 | TopUpNet HMAC callback endpoint implemented (`POST /callbacks/topupnet`, raw body, `X-Signature`) | `src/modules/callbacks/`, `src/main.ts` | Keep `rawBody: true`; invalid -> 401 + audit, duplicate -> 200 no-op, unknown -> 404, conflict with a final state -> discrepancy/audit without mutation. |
| D10 | Active workers implemented: re-query, notifications and velocity expiry run on a 5 s tick; schedules persist in PG `requery_schedules`, notifications in `notifications`, blocks in `accounts.blocked_until` | `src/modules/worker/`, `src/modules/payments/persistence/typeorm-requery.gate.ts`, `src/modules/fraud/fraud-check.gate.ts` | Keep schedule/block state restart-safe in PG; Redis only transports wake-up hints and must be rebuildable. |
| D11 | Notification pipeline implemented with a console provider by default, an HTTP SMS gateway provider when `SMS_GATEWAY_URL` is set, persisted retries (10 s/45 s/150 s, overridable via `NOTIFICATION_RETRY_DELAYS_SECONDS`) and `PENDING`/`SENT`/`UNDELIVERED` | `src/modules/notifications/` | Provider outage must never change payment state. |
| D12 | CI runs the hard-case suites with the full test run and enforces Jest coverage thresholds plus the domain coverage gate; a dependency-free load test now exists (`npm run test:load`) alongside the opt-in full-stack E2E runner (`npm run test:e2e`) | `.github/workflows/ci.yml`, `jest.config.js`, `scripts/coverage-domain.js`, `scripts/load-test.js`, `scripts/e2e-hard-cases.sh` | Keep thresholds unchanged; E2E/load evidence requires the Compose stack. |
| D13 | Local Node version may differ from container Node 22 | workspace vs `Dockerfile`, `package.json` | Use Node 22 for parity. |
| D14 | Duplicate diagram copies exist under `stitch/stitch/` | file listing | Treat `docs/design/` as canonical. |
| D15 | Reconciliation pipeline implemented (settlement import, duplicate-file no-op, discrepancy flagging, UNKNOWN resolution); daily totals report endpoint exists | `src/modules/reconciliation/`, `src/modules/system-config/` | Never auto-fix discrepancies; `Unknown` refund only after confirmed non-receipt. |

**Done in this slice:** OpenAPI/Swagger, ADRs, the ElectroCo v2 proof, the hard-case suites, coverage thresholds and the local CD script/workflow.

**Open follow-ups:** Phase 2 report PDF export, 8-minute demo video, and the `final` tag/push.

---

## 3. Directory & Module Map

### 3.1 Current Tree (actual)

```text
.
├── src/
│   ├── main.ts                  # bootstrap: validate env, raw body, shutdown hooks, ValidationPipe, filter, interceptor, Swagger, API_PORT
│   ├── app.module.ts            # ConfigModule + DatabaseModule + all feature modules + filter/interceptor
│   ├── app.controller.ts        # GET / and GET /health
│   ├── app.service.ts
│   ├── config/                  # configuration.ts (typed AppConfig), env.validation.ts (validateEnv + envValidationSchema)
│   ├── common/
│   │   ├── contracts/           # enums, ports, repositories, tokens, views
│   │   ├── money/               # Money value object + decimal transformer
│   │   ├── time/                # Cairo business date helper
│   │   ├── clock/               # ClockPort SystemClock
│   │   ├── errors/              # domain errors + HttpExceptionFilter
│   │   ├── http/                # SerializationInterceptor
│   │   ├── swagger/             # ApiPaylinkEndpoint decorator + shared error/envelope DTOs
│   │   ├── pagination/ security/ validation/
│   ├── database/
│   │   ├── data-source.ts       # TypeORM CLI DataSource (configuration -> buildDataSourceOptions)
│   │   ├── database.module.ts   # TypeOrmModule.forRootAsync + TRANSACTION_RUNNER
│   │   ├── typeorm.config.ts    # DATABASE_ENTITIES registry + buildDataSourceOptions/buildTypeOrmOptions
│   │   ├── transaction-runner.ts# SERIALIZABLE transaction retry runner
│   │   └── migrations/          # canonical main migrations + billing/payment additive migrations
│   ├── biller-integration/      # protocol adapters (ElectroCo/AquaCo/TopUpNet/NetCo), registry, facade, config
│   ├── integrations/billers/    # legacy #27/#28 BillerAdapter factory + deterministic stubs
│   ├── modules/
│   │   ├── accounts/            # registration/verification/block/unblock + RBAC
│   │   ├── auth/                # OTP, scrypt password, JWT access/refresh, guards
│   │   ├── wallets/             # wallet views/history, card/agent-cash top-ups, limits
│   │   ├── ledger/              # append-only ledger repository/service/gate
│   │   ├── audit/               # append-only audit repository/search/controller + payment audit gate
│   │   ├── idempotency/         # composite idempotency store/service/interceptor
│   │   ├── catalog/             # billers/services/fields/promotions CRUD + active catalog
│   │   ├── system-config/       # runtime config + daily totals reports
│   │   ├── support/             # payment lookup + account block/unblock
│   │   ├── billing/             # #27 fees, promotions, quotes, billers endpoint/service
│   │   ├── payments/            # #28 state machine, idempotency, fraud orchestration, persistence, POST /payments
│   │   ├── fraud/               # fraud chain + persistence gate
│   │   ├── notifications/       # notification rows, retry/backoff, provider port + console provider
│   │   ├── reconciliation/      # settlement import, discrepancies, UNKNOWN resolution
│   │   ├── callbacks/           # TopUpNet HMAC callback controller
│   │   └── worker/              # Redis hints, re-query worker, 5 s background tick
│   └── cli/bootstrap-admin.ts
├── docker/mocks/billers/server.js
├── scripts/run-migrations.js, scripts/smoke-test.sh, scripts/generate-openapi.ts, scripts/coverage-domain.js, scripts/deploy-local.sh
├── test/setup/jest.setup.ts, test/support/test-support.ts, test/unit/{hard-cases,delegation,...}
├── ui/ (index.html, company.html, styles.css, company.css, config.js, app.js, company.js, serve.js)   # dependency-free demo UI + separate Company Portal page, static server on :5173
├── docs/ (requirements.md, design/*.puml, adr/, openapi.json, electroco-v2-proof.md, quality-analysis.md, event-driven-evolution.md, testing-evidence.md, deployment.md, Report.*)
├── .github/workflows/ci.yml, cd.yml, deploy-local.yml
├── Dockerfile, docker-compose*.yaml, deploy.sh
├── package.json, package-lock.json, jest.config.js, tsconfig*.json
└── AGENT.md
```

**Shared persistence mapping decisions from the merge:** `billing/entities/{biller,biller-input-field,promotion}.entity.ts` re-export canonical catalog entities; `payments/entities/idempotency-key.entity.ts` re-exports canonical main `IdempotencyKeyEntity`; `AccountEntity`, `WalletEntity`, `AuditLogEntity`, `LedgerEntryEntity` are canonical main-shaped entities extended only with additive `payment_id` / payment-audit compatibility.

---

## 4. Core Workflows & State Management

### 4.1 Authentication & Authorization

- Roles: `CUSTOMER`, `AGENT`, `ADMIN`, `SUPPORT`, `FINANCE_ANALYST`, `AUDITOR`.
- JWT access + refresh secrets, token version revocation; guards on `/admin/*`, `/support/*`, `/accounts/me/verification-request`, `/accounts/:id/verification`, `/wallet`/top-up and audit routes.
- Verification: a CUSTOMER requests Basic -> Verified (`verification_requests`, one PENDING per account enforced by a partial unique index); an ADMIN approves (upgrade + audit in one transaction) or declines with an audited reason, or verifies an account directly via `PATCH /accounts/:id/verification`.
- Top-up card test PANs are env-configured (`CARD_TEST_PANS`, >=2 valid 12-19 digit PANs).
- Secrets never logged/committed; `.env` only.
- **Idempotency:** scope `(actorId, endpoint, key)`, TTL 24h; replay cached result, mismatch/in-flight -> `409`.

### 4.2 Payment State Machine (authoritative)

Implemented in `src/modules/payments/state/payment-state.ts`; persisted transitions in `payment_transitions` by `TypeOrmPaymentStore`, append-only with row locks.

```mermaid
stateDiagram-v2
  [*] --> Initiated
  Initiated --> FundsHeld: fraud pass + hold principal+fee
  Initiated --> Rejected: fraud fail / insufficient funds / biller disabled
  FundsHeld --> SentToBiller: live call or NetCo batch upload
  SentToBiller --> Completed: biller confirms success
  SentToBiller --> Failed: biller refuses / amount mismatch
  SentToBiller --> Unknown: 10s timeout / malformed response
  Unknown --> Completed: requery / callback / settlement paid
  Unknown --> Failed: requery / callback / settlement non-receipt
  Failed --> Refunded: release full hold + restore daily principal
  Completed --> [*]
  Rejected --> [*]
  Refunded --> [*]
  note right of Unknown
    No Unknown -> Refunded edge.
  end note
```

**Illegal:** any transition out of `Completed`/`Rejected`/`Refunded`; `Initiated -> SentToBiller`; `Unknown -> Refunded`; `FundsHeld -> Completed/Failed`; rejected attempts logged.

### 4.3 Pay-a-Bill End-to-End

`POST /payments` (required `Idempotency-Key` header; body `idempotencyKey` compatibility fallback) flows through `PaymentOrchestrator` and narrow ports all sharing one transaction:
1. Idempotency gate (replay/conflict).
2. Re-evaluate fee at payment time (promotions inclusive in Cairo); reject expired quote (>7 days) or changed total.
3. Create `Payment` in `Initiated`.
4. Fraud chain: account status -> velocity -> single-payment limit (5.00-10,000.00) -> daily limit (Basic 5,000 / Verified 30,000 principal, Cairo day); single before daily.
5. Atomic hold: lock wallet, verify sufficient ledger-derived available balance, append `HOLD` ledger legs, consume principal daily limit via payments, audit, transition to `FundsHeld`.
6. Transition `FundsHeld -> SentToBiller`; NetCo remains `FundsHeld` until batch.
7. Biller adapter pay call with 10 s timeout: success -> `Completed` + `CAPTURE` + 40% `COMMISSION` + audit; refusal -> `Failed` then `Refunded` + `RELEASE` + notify; timeout/malformed -> `Unknown` + persisted 1/5/15-minute `requery_schedules`, `202 Sent / Processing`.
8. Cache result under idempotency key; enqueue customer/agent notifications (the worker delivers them with retries).

### 4.4 Wallet & Ledger Rules

- No wallet balance columns; available/held derived via `SUM(ledger_entries.amount)` per bucket.
- Entry types: `TOP_UP`, `HOLD`, `RELEASE`, `CAPTURE`, `COMMISSION`; buckets `AVAILABLE`, `HELD`; DB sign-matrix checks; unique idempotency/reference constraints.
- Hold = available debit + held credit; release = held debit + available credit; capture = held debit; commission = available credit to agent wallet.
- Wallet history newest-first; audit search chronological ascending by default with optional `order=desc`.
- `LedgerService` writes audit in same transaction as ledger movement; corrections are reversing entries only.
- `LedgerRepository` (payment slice) exposes append/sum only; DB triggers reject UPDATE/DELETE.

### 4.5 Fees, Promotions & Commission

| Service | Rule | Example |
|---|---|---|
| ElectroCo | Fixed 2.50 | 100.00 -> 102.50 |
| AquaCo | Fixed 2.50 | 340.00 -> 342.50 |
| TopUpNet | 1.5%, min 1.00, HALF_UP 2 dp | 50.00 -> 1.00; 150.50 -> 2.26; 1000.10 -> 15.00 |
| NetCo | Tiered at 200.00: <=200 -> 2.00; >200 -> 4.00 | 200.01 -> 4.00 |
| Promotion | 0.00 fee, inclusive `Africa/Cairo` dates | overlap guard enforced |
| Agent commission | 40% of service fee HALF_UP on Completed only | fee 2.50 -> 1.00 |

Fees are evaluated at payment time; failures refund principal + fee with no commission. Fees/promotions/limits runtime-editable in `system_configurations`; commission/velocity/timeout/retry rules fixed.

### 4.6 Fraud & Limits

- Velocity: >5 distinct `Initiated` requests / 60 s -> 6th rejected and 10-minute account block; agent traffic exempt; expired blocks are released by the worker tick.
- Single payment 5.00-10,000.00; daily principal Basic 5,000 / Verified 30,000; daily top-ups Basic 30,000 / Verified 100,000.
- Consumption/restoration derived from immutable payment rows (not mutable counters); fees excluded.

### 4.7 Background Jobs & Callbacks

- `src/worker.ts` starts an application context with `WORKER_ENABLED=true`; `WorkerModule` ticks every 5 s. Redis keys `paylink:requery:due` / `paylink:notifications:due` are wake-up hints rebuilt from PostgreSQL on startup.
- Re-query schedules at 1/5/15 min are persisted on `Unknown` and cancelled on completion/refund; `RequeryWorkerService` queries the biller and resolves `Unknown -> Completed` (capture + commission) or `Unknown -> Failed -> Refunded` (release).
- TopUpNet-only callback `POST /callbacks/topupnet`: raw-body `X-Signature` HMAC-SHA256; invalid -> 401 + security audit, duplicate -> 200 no-op, unknown reference -> 404, valid resolves `Unknown -> Completed` or `Failed -> Refunded`; a status conflicting with an already-final payment is recorded as a discrepancy/audit and never mutates the final state.
- Notification retries 10 s/45 s/150 s with `PENDING`/`SENT`/`UNDELIVERED`; the default provider is `ConsoleNotificationProvider`, replaceable through `NOTIFICATION_PROVIDER`.
- Settlement reconciliation resolves leftover `Unknown` rows by Cairo business date and flags mismatches.
- Batch payment flow (`NetCoBatchService`, ADMIN/FINANCE_ANALYST): `POST /reconciliation/batches/:billerCode` moves `FundsHeld` payments of the selected biller for a Cairo business date to `SentToBiller` and returns the generated CSV; `POST /reconciliation/batches/:billerCode/results` parses the next-morning result CSV (`PAID` -> `Completed` + capture/commission, `REFUSED` -> `Failed` -> `Refunded` + release). NetCo has the only result parser today; other billers get a clear 400. Missing, duplicate, malformed, amount-mismatched or unknown lines are recorded as `OPEN` discrepancies and never refunded automatically. The old `/reconciliation/netco/...` routes remain as aliases.

### 4.8 Audit

Append-only, same transaction as money/admin action; denied attempts separate; no secrets/PANs; triggers + repositories forbid mutation; 5-year retention target.

---

## 5. Conventions & Guardrails

### 5.1 Code & Naming

- NestJS module-per-context; thin controllers; domain logic in services/domain classes; repositories isolate SQL.
- TypeScript `strictNullChecks` + `noImplicitAny`; DB `snake_case`, TS/DTO `camelCase`; enums uppercase strings.
- Store UTC timestamps; compute Cairo business day in app (`TZ=Africa/Cairo`).
- Validate DTOs globally; never leak secrets/PANs; never use JS `number` for monetary inputs.
- Illegal state transitions rejected/logged; no silent coercion.

### 5.2 Testing Requirements

- `jest.config.js`: roots `src` and `test/unit`, `testMatch: **/*.spec.ts`, `@app/*` -> `src/*`, setup `test/setup/jest.setup.ts`.
- Coverage `collectCoverageFrom`: `src/**/*.ts` excluding specs, `main.ts`, `database/migrations/**`; enforced global thresholds statements 70 / lines 70 / branches 45 / functions 60.
- Current local result: 54 suites / 317 tests passing; coverage 70.67% statements / 50.64% branches / 66.03% functions / 72.01% lines.
- NFR-6 domain gate: `npm run coverage:domain` (`scripts/coverage-domain.js`) reports 78.92% statements / 79.75% lines over 88 domain files and fails below 70. Hard cases live in `test/unit/hard-cases/`; CI runs the full suite with coverage and the domain gate.

### 5.3 Configuration & Secrets

- Copy `.env.example` -> `.env`; `CHANGE_ME` placeholders must be replaced; never commit `.env`.
- Required env validated by `validateEnv`: DB fields, `CARD_TEST_PANS` (>=2), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`; placeholder secrets rejected; `BUSINESS_TIMEZONE` defaults `Africa/Cairo` and validated.
- Biller/HTTP/mock settings from `.env.example`; Compose overrides DB host and injects service URLs/timezones. TopUpNet callback verification uses `BILLER_CALLBACK_HMAC_SECRET`; ElectroCo signing uses `ELECTROCO_HMAC_SECRET`; `WORKER_ENABLED=true` starts the background tick.
- Runtime config in `system_configurations`; core rules static.

### 5.4 Git / CI Discipline

- CI gate: `npm ci -> lint -> build -> test --coverage (thresholds) -> coverage:domain`, production image build, compose config, stack smoke, `/health`.
- CD: hosted `.github/workflows/cd.yml` stays manual (`workflow_dispatch`) until GHCR/server secrets are configured; local deployment runs `bash scripts/deploy-local.sh` on the machine hosting the Compose stack. Rollback is automatic on failed health check; the schema is not rolled back.
- Dependabot updates npm/Docker/Compose/Actions weekly.
- Branch workflow: do not push until explicitly approved with target branch.

---

## 6. Build, Run, Test, Deploy

### 6.1 Local (Node)

```bash
npm ci
npm run lint
npm run build
npm test -- --ci --coverage --runInBand
npm run coverage:domain   # domain coverage gate (needs the coverage output above)
npm run openapi:generate  # regenerate docs/openapi.json after controller/DTO changes
cp .env.example .env     # set DB_PASSWORD / JWT secrets / biller keys
npm run migration:run    # TypeORM CLI via src/database/data-source.ts
npm run start:dev        # Nest watch; API_PORT default 3000
npm run start:worker     # background tick (WORKER_ENABLED=true)
npm run build && npm run start:prod
npm run ui               # demo UI static server on http://localhost:5173 (no build step; needs the API running)
```

Health: `GET http://localhost:3000/health` -> `{"status":"ok","uptime":...}`.
API surfaces: see §1.3. `TODO(auth)` placeholder payer/customer IDs remain for legacy billing/payments flows.

### 6.2 Docker Compose

```bash
cp .env.example .env
docker compose up -d --build --wait
docker compose --profile migrate run --rm --build migrate   # fresh DB / schema changes
curl http://localhost:3000/health
docker compose down -v
```

Services: `api`, `worker`, `migrate` (profile `migrate`), `postgres` 16, `redis` 7, `mock-electroco`, `mock-aquaco`, `mock-topupnet`, `mock-netco`. Migration runner: `docker compose --profile migrate run --rm migrate` (`node scripts/run-migrations.js prod`). `postgres`/`redis` are the only dependencies of `api`/`worker`; migrations are profile-gated so run them explicitly on a fresh database. Swagger UI: `http://localhost:3000/docs`.

### 6.3 Production / Server

Production image uses non-root `node`, `tini`, healthcheck, resource limits; Compose overrides via `docker-compose.prod.yaml` / `docker-compose.deploy.yaml`; `deploy.sh` dumps pre-migration, runs migrations, starts API, supports confirm/rollback of image only (schema not rolled back, so migrations must be expand/contract). Lock/state files `.candidate_image`, `.good_image`, `.deploy.lock`, dumps under `${BACKUP_DIR}`.

### 6.4 CI/CD Commands (reference)

CI `.github/workflows/ci.yml` runs on push/PR with coverage thresholds and the domain gate. Hosted CD `.github/workflows/cd.yml` is manual (`workflow_dispatch`). Local deployment is `bash scripts/deploy-local.sh` on the machine hosting the Compose stack (build -> migrate -> health gate -> automatic image rollback). Full runbook: `docs/deployment.md`.

### 6.5 Demo UI (`ui/`)

```bash
# 1) API + DB + mock billers must be running (npm run stack:up, or npm run start:dev)
# 2) Serve the static UI (zero dependencies, serves only ui/):
npm run ui                       # http://localhost:5173 (override with UI_PORT / UI_HOST)
# 3) Open http://localhost:5173, optionally override the API base URL on the login screen
#    (default http://localhost:3000 from ui/config.js; stored per browser in localStorage)
```

- The API allows CORS from `http(s)://localhost` / `127.0.0.1` on any port; extra origins via `CORS_ORIGINS=https://a.example,https://b.example` in `.env`.
- Login with any existing account (e.g. an ADMIN from `.env` `INITIAL_ADMIN_*`, or a registered CUSTOMER). Self-registration (`POST /auth/register`) always creates a `CUSTOMER`; AGENT/SUPPORT/FINANCE_ANALYST/AUDITOR accounts are provisioned server-side and log in through the same form.
- Demo path: register/login -> Wallet (card top-up, test PAN e.g. `4111111111111111`) -> Bill Inquiry -> `TOPUPNET / MOBILE_TOPUP` (mobile `01000000000`, requested amount `50.00`) -> Proceed to Pay -> `POST /payments` returns `202 UNKNOWN` for the async TopUpNet mock; clicking *Retry with exact same key* / *Retry* replays the same `Idempotency-Key` and shows `cached: true`. Late outcomes can be forced on the mock biller control endpoint (`POST http://127.0.0.1:18083/__control` with `{"status":"CONFIRMED"}` or `"REFUSED"`); the mock SMS/OTP and biller controls are dev-only tools.
- Catalog-added billers without a dedicated integration (e.g. a new `GASCO`) quote/pay through the generic demo adapter (requested amount or 200.00); a production deployment must register a real adapter for that biller.
- Known pre-existing demo data issue (not a UI bug): the seeded `ELECTROCO`/`AQUACO` rows have a placeholder `fee_config_json` (`{"additionalProp1":{}}`) that makes fee calculation fail. The error is shown verbatim in the UI banner; `TOPUPNET` is the reliable live path. Fix via `PATCH /admin/billers/:id` as ADMIN if needed for a demo.
- Bill Inquiry as a `CUSTOMER` hides the biller subscriber inputs (`customerId`, `mobileNumber`, `accountNumber`, `subscriberNumber`, …) and sends the signed-in account's `mobile` as `subscriberIdentifier`; `AGENT` keeps the dynamic subscriber fields plus the optional customer account id. Batch billers (NetCo) are quoted through the batch-safe local adapter instead of the live facade, so `NETCO` quoting works whether `NETCO_BATCH_ENABLED` is true or false (payments stay in the batch/FundsHeld flow). HTTP `503` is now labelled `SERVICE_UNAVAILABLE` instead of `INTERNAL_ERROR`. NetCo accept/refuse is not a callback: upload the batch (`POST /reconciliation/netco/batch`) and import the result file (`POST /reconciliation/netco/results`) as ADMIN/FINANCE_ANALYST; the TopUpNet callback endpoint intentionally does not resolve NetCo.
- Navigation is role-aware: `CUSTOMER`/`AGENT` see Wallet & Ledger, Bill Inquiry, Pay Bill, Timeline and Account; staff roles (`ADMIN`, `SUPPORT`, `FINANCE_ANALYST`, `AUDITOR`) never see Wallet & Ledger or Pay Bill (API 403s for those roles) — they land on Support & Admin and get only Bill Inquiry (read-only catalog), Timeline, Account and the tools their role allows. Opening `#/wallet` or `#/pay` as staff redirects to `#/support`.
- **Company Portal (demo biller simulator)** — a **separate page**, `http://localhost:5173/company.html` (alias `/company`; no PayLink login needed), linked from the SPA sidebar ("Company (demo)"), the Account capability card, and the Pay Bill result for `UNKNOWN`/`FUNDS_HELD` payments as `company.html?ref=<paymentRef>` (which auto-selects the owning company and that request). On first visit the company list is seeded from `GET /catalog/billers` (fallback `TOPUPNET`); the user can also add companies (name + biller code `^[A-Z0-9][A-Z0-9_-]{1,31}$`, unique code/name) and "Sync from biller catalog". The chosen company is remembered in localStorage (`paylink.companyPortal.selected`); requests are the browser's recent `POST /payments` entries (`paylink.ui.recentPayments`) whose biller code matches the selected company's code — entries for other companies or without a biller code are never listed, so a company only sees and resolves its own requests. Selecting a request lets the company accept (`CONFIRMED` → `COMPLETED`) or decline (`REFUSED` → `FAILED` → `REFUNDED`, funds released) an in-flight TopUpNet payment, which also frees the same biller + subscriber number to be paid again (`409 Same bill already has a payment in progress` no longer applies); final requests cannot be decided. The page calls `POST /__sim/callback` on `ui/serve.js`; that endpoint reads `BILLER_CALLBACK_HMAC_SECRET` server-side (process env or repo `.env`, quotes/comment stripped), builds `{paylinkReference, status, billerReference?, failureReason?}`, signs the raw JSON body as hex HMAC-SHA256 in `X-Signature`, and forwards it to `${apiBase}/callbacks/topupnet` (apiBase restricted to localhost/127.0.0.1). Only a demo convenience for resolving `UNKNOWN` payments without the mock biller control or settlement import — PayLink never asks a customer to confirm payments and this simulator does nothing in production. The browser sends only `{apiBase, paymentRef, action, billerReference}`; the secret is never exposed. Because the API has no biller-facing payment list endpoint, the company list and request list are browser-local (`localStorage`).
- **Wallet & Ledger auto-refresh** — after every `POST /payments` result (the Pay Bill screen and the Timeline "Replay this request" button) the UI silently re-fetches `GET /wallets/me` + `GET /wallets/me/history` into its cache, so the Wallet screen shows the new available/held amounts as soon as it is opened; opening `#/wallet` always re-checks in the background, and a `storage` event from the Company Portal tab (accept/decline writes `paylink.ui.recentPayments`/`lastPayment`) triggers the same refresh. Background re-renders keep the focused top-up input and its caret. Cached wallet state is cleared on logout, session expiry and login so another account's balances are never shown. Responses that arrive after leaving the wallet screen only update the cache and never overwrite the current screen.
- No customer-facing payment GET/list endpoint exists: the UI keeps the last `POST /payments` result and recent payment refs in `localStorage`, and authoritative timelines are read through `GET /support/payments/:reference` (SUPPORT only).
- The UI is plain static files: no bundler, no framework, not covered by ESLint/Jest. `npm run lint`, `npm run build`, and Jest cover `src/` and `test/` as before.

---

## 7. Fragile Areas & Do-Not-Touch Rules

1. **State machine:** only transitions in §4.2; `Completed`/`Rejected`/`Refunded` terminal; no `Unknown -> Refunded`.
2. **Ledger/audit immutability:** no UPDATE/DELETE paths; no mutable wallet balance columns; corrections are reversing entries.
3. **Money arithmetic:** no floating point; never change `HALF_UP`/2 dp/EGP without requirements change.
4. **Idempotency:** never bypass composite key; never duplicate payment/hold/ledger for replay; preserve 24h TTL and `409` semantics.
5. **Fixed core rules:** 40% commission, 10 s timeout, velocity >5/60 s -> 10 min block, requery 1/5/15 m, notification 4 attempts - not admin-editable.
6. **Unknown safety:** funds stay held; no auto-refund; require confirmed non-receipt.
7. **Biller isolation:** protocol logic only in `src/biller-integration/` plus config; legacy stubs remain in `src/integrations/billers/` for billing/payments tests.
8. **Cairo business day:** limits/promotions/daily totals use `Africa/Cairo`.
9. **Deploy/rollback:** dump before migrations; migrations must remain backward compatible; preserve Compose override semantics.
10. **Security:** never expose inspector publicly; never log secrets/PANs; never commit `.env`; keep Redis `noeviction`.
11. **CI/CD:** hosted CD stays manual until secrets/environments are configured; local deploy on `main` must keep the health gate and automatic image rollback. Never bypass the pre-migration dump on the server path.
12. **Schema sharing:** billing/catalog and payment/API idempotency entities are intentionally unified; keep one canonical TypeORM mapping per table and keep migration compatibility patches (`IF NOT EXISTS` / additive columns) aligned.
13. **Diagrams:** `docs/design/` canonical; do not silently edit `stitch/stitch/` copies.
14. **OpenAPI:** regenerate `docs/openapi.json` with `npm run openapi:generate` whenever a controller, route or request DTO changes; `/docs` and `/docs-json` must stay in sync with the API.

---

## 8. Changelog / Living Architecture Log

Append a new row for every architectural/dependency/API/schema/directory/workflow change. Keep newest first.

| Date (UTC) | Agent / Author | Change | Files |
|---|---|---|---|
| 2026-12-20 | OpenCode | Made catalog-added billers usable in the demo. `BillerAdapterFactory` now returns a cached generic demo adapter for billers without a dedicated integration (inquiry uses `requestedAmount` or 200.00), and billing/payment fall back to it only when the live registry reports `BillerAdapterNotFoundError`; real adapters are still preferred. Bill Inquiry now shows the amount field for percentage/tiered fee strategies, so a custom biller created with `PERCENT_MIN`/`minimumFee` is quoted instead of returning `503 SERVICE_UNAVAILABLE`. Added factory/generic-adapter and billing-fallback tests. Full suite: 61 suites / 347 tests passed; build passed. | `src/integrations/billers/{biller-adapter.factory.ts,stub-biller.adapter.ts,stub-biller.adapter.spec.ts,biller-adapter.factory.spec.ts}`, `src/modules/billing/{billing.service.ts,billing.db.service.spec.ts}`, `src/modules/payments/integration/adapter-biller-payment.gateway.ts`, `ui/app.js`, `AGENT.md` |
| 2026-12-20 | OpenCode | Verification requests, company-selectable batch tab and strategy-aware fee fields. Added `verification_requests` (migration `1765400006000`) with customer `POST/GET /accounts/me/verification-request` and admin `GET /admin/verification-requests` + `POST /admin/verification-requests/:id/approve|decline`; approve reuses the direct admin upgrade transaction. Generalized the batch endpoints to `POST /reconciliation/batches/:billerCode` and `.../results` (NetCo aliases retained; NetCo remains the only result parser). Demo UI: Batch payments tab (company select, batch date, CSV upload/result import), Verification requests tab (direct verify + pending approve/decline), customer account verification panel, and strategy-aware fee inputs (`FIXED` fee, `PERCENT_MIN` rate/minimumFee, `TIERED` threshold/tier fees) replacing free-form JSON in the biller catalog forms. Verified against the local stack: customer request -> admin approve -> account VERIFIED; migration applied; OpenAPI regenerated (39 paths / 42 operations); full Jest suite 60 suites / 343 tests passed before the final UI-only tweaks. No core-rule, state-machine or payment-flow changes. | `src/modules/accounts/*`, `src/common/contracts/enums.ts`, `src/database/{typeorm.config.ts,migrations/1765400006000-CreateVerificationRequests.ts}`, `src/modules/reconciliation/*`, `ui/app.js`, `docs/openapi.json`, `AGENT.md`, `README.md` |
| 2026-12-20 | OpenCode | Demo UI admin parity: added two ADMIN tabs to Support & Admin. **Biller catalog** lists `GET /admin/billers`, creates billers (`POST /admin/billers`), edits/disables billers (`PATCH /admin/billers/:id` incl. name/type/fee strategy/fee JSON/status), creates services (`POST /admin/billers/:id/services`) and edits/disables services (`PATCH /admin/billers/:id/services/:serviceId`). **Runtime config** lists `GET /admin/config` and saves editable keys with a mandatory reason through `PATCH /admin/config/:key`; protected core rules stay disabled. UI-only change; no API, schema, state-machine or Money logic changed. Verified with `node --check ui/app.js`. | `ui/app.js`, `README.md`, `AGENT.md` |
| 2026-12-20 | OpenCode | Wired runtime configuration into behavior and implemented the NetCo batch resolution flow. (1) `LIMITS_CONFIG_PORT` now resolves to `SystemConfigService`, and `FraudCheckGate` reads admin-edited single-payment/daily limits for new payment checks (static rules remain the fallback). (2) Billing prefers runtime `fees.*` values for standard service kinds when the biller strategy matches, falling back to the biller row. (3) Added `POST /reconciliation/netco/batch` (FundsHeld -> SentToBiller + generated CSV) and `POST /reconciliation/netco/results` (result CSV: PAID -> Completed + capture/commission, REFUSED -> Failed -> Refunded + release; missing/duplicate/malformed/amount-mismatch/unknown lines become OPEN discrepancies, never auto-refunds). (4) Added specs for fraud overrides, runtime fee mapping, fee precedence, daily totals and NetCo resolution. Regenerated `docs/openapi.json` (33 paths / 35 operations). No state-machine or schema changes; core rules (40% commission, velocity, 10 s timeout, retries) remain static. | `src/modules/fraud/{fraud-check.ts,fraud-check.gate.ts,fraud-check.spec.ts}`, `src/modules/wallets/wallets.module.ts`, `src/modules/payments/payments.module.ts`, `src/modules/billing/{billing.service.ts,billing.module.ts,billing.db.service.spec.ts}`, `src/modules/system-config/{system-config.service.ts,reports.service.spec.ts}`, `src/modules/reconciliation/{netco-batch.service.ts,netco-batch.service.spec.ts,reconciliation.controller.ts,reconciliation.module.ts,dto/netco-batch.dto.ts}`, `test/unit/modules/system-config/system-config.service.spec.ts`, `docs/openapi.json`, `AGENT.md` |
| 2026-12-20 | OpenCode | Fixed NetCo quoting and simplified the customer payment form. `BillingService` now routes `BATCH` billers (NetCo) to the local batch-safe adapter instead of the live `BillerFacade`, which either had no NetCo adapter registered (`NETCO_BATCH_ENABLED=false`) or rejected live inquiry, producing a 503; 503 now maps to the new `SERVICE_UNAVAILABLE` error code instead of `INTERNAL_ERROR`. In the demo UI, `CUSTOMER` Bill Inquiry hides the biller subscriber fields (`customerId`/`mobileNumber`/`accountNumber`/…) and uses the signed-in account mobile as `subscriberIdentifier`; `AGENT` behaviour is unchanged. Added regression tests for both. Verified: targeted Jest suites (12 tests) and `npm run build`. No API route, schema or state-machine change. | `ui/app.js`, `src/modules/billing/billing.service.ts`, `src/modules/billing/billing.db.service.spec.ts`, `src/common/errors/errors.ts`, `test/unit/common/http-exception.filter.spec.ts`, `README.md`, `AGENT.md` |
| 2026-12-18 | OpenCode | Demo UI robustness: both pages (`index.html`, `company.html`) now carry an inline no-blank-screen fallback — if the app script fails to load or throws during startup, a readable "could not start" panel shows the error message, the failing script URL + line (or the script that failed to load via `onerror`), and a Reload button, instead of a white page. Script/style references use a `?v=20261218` query (ignored by `serve.js`, which resolves on pathname only) to bypass stale browser caches. Verified in fresh Chrome/Edge profiles (normal pages, blocked-script fallback, SPA routes, portal). | `ui/index.html`, `ui/company.html`, `AGENT.md` |
| 2026-12-18 | OpenCode | Demo UI: Wallet & Ledger now refreshes its EGP balances and ledger automatically after each payment (a silent background `GET /wallets/me` + history fetch after every `POST /payments` result and the Timeline replay), every time the screen is opened, and when the Company Portal tab records a biller decision (cross-tab `storage` event); cached wallet state is cleared on logout/session expiry/login, and background re-renders preserve focus/caret in the top-up form. UI-only change; no API, state machine, Money logic, schema or backend changes. Updated AGENT.md §6.5 and README. | `ui/app.js`, `AGENT.md`, `README.md` |
| 2026-12-18 | OpenCode | Moved the Company Portal out of the SPA into its own **separate page** (`ui/company.html` + `company.js` + `company.css`, served at `/company.html` and `/company`): the user chooses the company they work for, can add companies (name + biller code) or re-sync them from `GET /catalog/billers`, and only that company's requests are listed and decidable (recent `POST /payments` entries whose biller code matches; others excluded). Added a `?ref=<paymentRef>` deep link used by the Pay Bill result link (and legacy `#/biller` → `company.html` redirect); accept/decline still goes through the `ui/serve.js` `POST /__sim/callback` simulator with the HMAC secret read server-side. Also fixed shared `ui/styles.css` icon sizing (bare inline SVGs in panel titles, result titles and locked notes rendered at full size; default `svg` sizing added plus a no-underline anchor nav link). No API contracts, state machine, Money logic, schema, or backend code changed. Updated AGENT.md §1.3/§6.5 and README. | `ui/{company.html,company.css,company.js,app.js,styles.css,serve.js}`, `AGENT.md`, `README.md` |
| 2026-12-18 | OpenCode | Added the Company Portal (`#/biller`) to the demo UI plus a demo-only biller simulator in `ui/serve.js` (`POST /__sim/callback`): signs a TopUpNet outcome callback with `BILLER_CALLBACK_HMAC_SECRET` server-side (env or repo `.env`, never sent to the browser) and forwards it to the API's public `POST /callbacks/topupnet` webhook so an in-flight `UNKNOWN` payment can be accepted (`COMPLETED`) or declined (`FAILED` → `REFUNDED`) from the UI; Pay Bill result card links to it for `UNKNOWN`/`FUNDS_HELD` results. Reverted the earlier 409-banner hint and related doc tweaks. No API contracts, state machine, Money logic, schema, or backend code changed in this step. Updated AGENT.md §1.3/§6.5 and README. | `ui/{app.js,serve.js}`, `AGENT.md`, `README.md` |
| 2026-12-18 | OpenCode | Added a dependency-free demo web UI under `ui/` (plain HTML/CSS/JS SPA + zero-dependency static server `serve.js`, run with `npm run ui` on `:5173`): auth (login/register, token countdown + refresh), wallet & ledger with card/agent-cash top-ups, live biller inquiry + quote, pay-a-bill with editable `Idempotency-Key`, replay and explicit 200/202/422/409 handling, payment timeline via the SUPPORT lookup, and role-gated Support/Admin tools (lookup, block/unblock, settlement CSV import, audit logs, daily totals). No API contracts, state machine, Money logic, or schema changed; `src/main.ts` only gained localhost-origin CORS (`CORS_ORIGINS` optional) so the separately served UI can call the API. Updated AGENT.md §1.3/§3.1/§6 and README with UI run instructions. | `ui/{index.html,styles.css,config.js,app.js,serve.js}`, `src/main.ts`, `package.json`, `README.md`, `AGENT.md` |
| 2026-12-18 | OpenCode | Dropped the self-hosted runner path: the brief accepts local deployment via Compose on a team laptop, so removed the runner package from the machine, deleted `.github/workflows/deploy-local.yml`, and updated the deployment docs/report to describe the manual health-gated deploy script only. The Docker stack is unaffected. Historical log rows below are kept as-is (append-only log). | `.github/workflows/deploy-local.yml`, `docs/{deployment.md,deploy-local-evidence.md,deployment-comparison.md,phase2-report.md}`, `README.md`, `AGENT.md` |
| 2026-12-18 | OpenCode | Completed Phase 2 checklist #9 (and #6's changed-files list). Added `docs/phase2-report.md` (architecture overview, 5-pattern catalogue with before/AI answer/critique/final code, test and coverage results, pipeline + local deploy description, exact ElectroCo v2 changed files, AI lessons, limitations), `docs/deployment-comparison.md` (local laptop vs cloud VM vs managed containers: cost/scaling/risk), 6 Phase 2 entries to `docs/prompt-log.md` (all corrected or rejected), and a true two-command clean-run flow (`npm run setup` generates `.env` secrets; `npm run stack:up` starts DB/Redis, migrates, then starts the stack) via `scripts/setup-env.js` and `scripts/stack-up.js`. Removed stale OTP variables from `.env.example`. | `docs/{phase2-report.md,deployment-comparison.md,prompt-log.md}`, `scripts/{setup-env.js,stack-up.js}`, `package.json`, `README.md`, `.env.example`, `AGENT.md` |
| 2026-12-18 | OpenCode | Worked on Phase 2 checklist #8 (local deploy). Fixed two production-build defects: `tsconfig.build.json` now sets `rootDir: ./src` + `include: ["src/**/*.ts"]` (previously `dist/src/main.js`, breaking `migration:run:prod` and `CMD node dist/main.js`), and the incremental build info moved to `dist/` and is ignored in `.gitignore`/`.dockerignore` (a root-level `tsconfig.build.tsbuildinfo` was copied into the Docker context and made `tsc` skip emit). Verified `scripts/deploy-local.sh` end to end: clean migrate + healthy deploy tagged `paylink-api:local-d3a89ab`, and a forced health-gate failure restored `paylink-api:local-rollback` with the API healthy again. Installed the v2.339.1 self-hosted runner package at `C:\Users\Asus\actions-runner` and documented registration; runner registration and the main-branch workflow evidence remain pending a GitHub registration token. Added `PAYLINK_ENV_FILE` provisioning to `deploy-local.yml` because checkout cleans the gitignored `.env`. | `tsconfig.build.json`, `.dockerignore`, `.gitignore`, `.github/workflows/deploy-local.yml`, `docs/{deployment.md,deploy-local-evidence.md}`, `AGENT.md` |
| 2026-12-18 | OpenCode | Added full-stack integration/E2E evidence and load testing (Phase 2 checklist #5). New opt-in Jest E2E suite (`npm run test:e2e`) drives all 8 hard cases plus settlement mismatch/duplicate over the running Compose stack (API + worker + PostgreSQL + Redis + mock billers/SMS); mock billers gained a `/__control` scenario endpoint for timeout/refusal injection; an HTTP SMS gateway provider (used when `SMS_GATEWAY_URL` is set) and a mock SMS service make the SMS-outage retry/`UNDELIVERED` path testable end to end; `scripts/load-test.js` (`npm run test:load`) measures health/wallet/quote under concurrency with p95 and error-rate thresholds. Jest thresholds unchanged. Verification: `npm run lint`, `npm run build`, `npm test -- --ci --coverage --runInBand` (55 suites / 317 tests), `npm run coverage:domain` (78.93% statements / 79.75% lines, 89 files), `npm run test:e2e` (9/9 passed; evidence in `docs/e2e-results.txt`), `npm run test:load` (10 VUs / 20 s, 380 rps, 0% errors, p95 quote 65.5 ms; evidence in `docs/load-test-results.json`). | `test/e2e/hard-cases.e2e.spec.ts`, `jest.e2e.config.js`, `scripts/e2e-hard-cases.sh`, `scripts/load-test.js`, `docker/mocks/billers/server.js`, `docker/mocks/sms/server.js`, `docker-compose.yaml`, `src/modules/notifications/{notifications.module.ts,notifications.service.ts,providers/http-sms-notification.provider.ts}`, `test/unit/notifications/http-sms-notification.provider.spec.ts`, `.env.example`, `.gitignore`, `package.json`, `docs/{testing-evidence.md,e2e-results.txt,load-test-results.json}`, `AGENT.md` |
| 2026-12-18 | OpenCode | Completed Phase 2 steps 1-5 (assignment items #4/#5/#7/#8). Added OpenAPI/Swagger documentation for the full controller surface (UI `/docs`, JSON `/docs-json`, 32 paths / 34 operations, generated and committed spec) with reusable decorators and DTO annotations. Added hard-case suites (timeout -> `UNKNOWN` with funds held, refusal -> refund + notification, duplicate payment replay, add-biller isolation, concurrent holds, SMS outage retries, conflicting callback, settlement mismatch/duplicate) and delegation/worker suites, with enforced Jest thresholds (70/70/45/60) and a 70% domain coverage gate. Added 11 ADRs, quality analysis, event-driven evolution, testing evidence and ElectroCo v2 isolation proof (17 adapter tests; no ElectroCo reference in core payment/ledger code). Added push-to-main local deployment on a self-hosted runner with health gate and automatic image rollback, plus a CI domain-coverage step. Verification: `npm run lint`, `npm run build`, `npm test -- --ci --coverage --runInBand` (54 suites / 317 tests; 70.67% statements / 50.64% branches / 66.03% functions / 72.01% lines), `npm run coverage:domain` (78.92% statements / 79.75% lines, 88 files), `docker compose config --quiet`. Nothing committed, tagged or pushed. | `src/main.ts`, `src/common/swagger/`, `src/**/*.controller.ts`, `src/**/dto/*.ts`, `scripts/generate-openapi.ts`, `scripts/coverage-domain.js`, `scripts/deploy-local.sh`, `docs/openapi.json`, `docs/adr/`, `docs/{electroco-v2-proof,quality-analysis,event-driven-evolution,testing-evidence,deployment}.md`, `test/unit/{hard-cases,delegation}/`, `jest.config.js`, `.github/workflows/{ci,deploy-local}.yml`, `package.json`, `AGENT.md` |
| 2026-12-17 | OpenCode | Fixed full-stack Docker/Compose startup and runtime payment wiring: injected symbol tokens into `PaymentOrchestrator` with `useExisting` mappings in `PaymentsModule`, added module-metadata DI regression test, and added `.gitattributes` (`*.sh` LF) so smoke scripts run on Windows. Verified production image build, `docker compose config`, fresh Compose wait with all services healthy, smoke script, full migrations on fresh DB and main-only upgrade path, plus live auth/card top-up/quote/payment/ledger/idempotency replay flow. Final checks: lint, build, 49 suites / 292 tests, coverage 66.29% statements / 67.71% lines. Nothing pushed. | `src/modules/payments/orchestration/payment-orchestration.ts`, `src/modules/payments/payments.module.ts`, `src/modules/payments/payments.module.di.spec.ts`, `.gitattributes`, `AGENT.md` |
| 2026-12-17 | OpenCode | Merged `origin/main` (`c22b2fe`) into `moaz`: merged package deps/scripts and lockfile, combined `AppModule`/bootstrap config and validation APIs, unified `Money` APIs, canonicalized shared entities (Account/Wallet/AuditLog/LedgerEntry/IdempotencyKey) and entity re-exports, preserved both billing-stub and protocol biller integration stacks. Reconciled overlapping migrations to canonical main schema plus additive payment tables/columns/triggers (`payment_id`, `idempotency_keys.created_at`, widened idempotency status check) and made main migrations `IF NOT EXISTS`/trigger-recreate safe. Verification: lint, build, 48 suites / 291 tests, coverage 62.04% statements / 63.82% lines. Nothing pushed. | `package.json`, `package-lock.json`, `jest.config.js`, `src/app.module.ts`, `src/main.ts`, `src/config/env.validation.ts`, `src/common/money/money.ts`, `src/database/typeorm.config.ts`, `src/database/data-source.ts`, `src/database/migrations/*`, `src/modules/{accounts,audit,billing,idempotency,ledger,payments,wallets}`, `AGENT.md` |
| 2026-12-17 | OpenCode | Fixed full-stack Docker startup: `AuthModule` constructs `ScryptPasswordHasher` via factory; provided `SystemClock`/`CLOCK_PORT` in Catalog/SystemConfig/Ledger modules and imported AccountsModule into LedgerModule. Verified image build, Compose wait, smoke, migrations, lint/build and 192 unit tests at that integration point. | `src/modules/auth/auth.module.ts`, `src/modules/catalog/catalog.module.ts`, `src/modules/system-config/system-config.module.ts`, `src/modules/ledger/ledger.module.ts` |
| 2026-12-17 | OpenCode | Merged `main` with `feat/biller-catalog-admin-support-reports` into integration branch; combined AppModule wiring, env, scripts, deps, Jest roots/build excludes, then Issue 1 catalog/config/support/reports scope: catalog/admin/promotion CRUD, runtime config/report endpoints, support payment/account actions, migration `1765400004000`, guards/audit actions. Later main merge added auth/accounts/wallets/ledger/idempotency/support and biller protocols. | `src/modules/{catalog,system-config,support,auth,accounts,wallets,ledger,idempotency}/`, `src/biller-integration/`, `docker/mocks/billers/server.js`, migrations |
| 2026-12-15 | OpenCode (Issue #28 Phases B/C) | Implemented payment persistence and API wiring: additive payment migration (wallets, ledger/payments, payment_transitions, idempotency_keys composite, requery_schedules, biller_callbacks, audit), append-only triggers, ledger-derived balances, transaction-scoped adapters, `POST /payments`, `BillerAdapter.pay/queryStatus` stubs, persisted 1/5/15-minute requery rows, velocity blocks, no-op notification port. Active workers/webhook/providers/reconciliation deferred. | `src/database/migrations/1710000001000-AddPaymentSchema.ts`, `src/modules/{payments,fraud,ledger,audit,wallets}/`, `src/integrations/billers/` |
| 2026-12-15 | OpenCode (Issue #28 Phase A) | Added pure payment domain: immutable state machine, fraud chain, composite-key idempotency, Cairo date helper, orchestrator with narrow ports + unit tests. | `src/common/time/`, `src/modules/fraud/`, `src/modules/payments/` |
| 2026-12-15 | OpenCode (Issue #27) | Implemented FR-7/FR-8/FR-16 billing slice: `Money`, fee strategies, Cairo promotions, 7-day quotes, biller catalog + stubs, `GET /billers`, `POST /quotes`, schema migration, fail-fast env validation, global ValidationPipe. | `src/common/money/`, `src/config/`, `src/database/`, `src/integrations/billers/`, `src/modules/{accounts,billing}/` |
| 2026-12-11 | OpenCode | Created `AGENT.md`; documented architecture from PlantUML diagrams + requirements, mapped skeleton, discrepancies and invariants. | `AGENT.md` |
