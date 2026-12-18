# AGENT.md - PayLink Architectural Source of Truth

> ## AGENT MAINTENANCE RULE (MANDATORY - READ BEFORE ANY TASK)
>
> **Before finishing any task that modifies system architecture, adds/removes dependencies, alters APIs or database schemas, changes directory structure, or updates core workflows, you MUST update `AGENT.md` to reflect those changes and append a brief entry to the [Changelog](#8-changelog--living-architecture-log).**
>
> This applies to **you and every future agent**. Do not leave `AGENT.md` out of sync with the codebase. If a change makes a statement in this file false, fix it in the same task. Architectural change without an `AGENT.md` update is an incomplete task.

**Repository state as of 2026-12-17:** merged `origin/main` (auth/accounts/wallets/ledger/catalog/admin/system-config/support/biller-integration/mock stack) with the Issue #27 billing slice (FR-7/FR-8/FR-16) and Issue #28 Phases A-C payment orchestration/persistence on branch `moaz`. The runtime HTTP API exposes the merged controller surface listed in §1.3. Active workers/timers, TopUpNet HMAC webhook execution, real SMS/push providers, settlement reconciliation workers and refund workflows remain **deferred/specification only**. See §2.6.

**Source-of-truth precedence:** `docs/requirements.md` (business rules / acceptance criteria) -> `docs/design/*.puml` (target structure) -> `src/` (what actually runs today). When claims conflict, follow the higher source for intent, describe actual behavior from `src/`, and log the conflict in §2.6.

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
| Queue/Redis | Redis 7 in Compose (transient transport only); no Redis client/jobs yet | `docker-compose.yaml` |
| Tests | Jest 30 + ts-jest (`roots: src + test/unit`, coverage over runtime TS) | `jest.config.js` |
| Containers/CI | Docker multi-stage, Compose, GitHub Actions | `Dockerfile`, `.github/workflows/` |

**Money:** EGP only, `DECIMAL(19,2)` in DB, bigint fixed-scale `Money` plus `decimal.js` transformer, rounding `HALF_UP`, never floating point. Both the #27/#28 API (`Money.parse/of/add/subtract/multiply/roundToCents/min/max/toCents`) and the main Decimal-facing API (`Money.from/add/sub/mul/pct/eq/gt/gte/lt/lte/negated/isZero/isNegative`) are supported.

### 1.3 Current Implementation Reality

| Area | State | Evidence |
|---|---|---|
| HTTP API | `GET /`, `GET /health`; auth `POST /auth/registration/otp`, `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`; accounts `PATCH /accounts/:id/verification`; wallet `GET /wallets/me`, `GET /wallets/me/history`, `POST /topups/card`, `POST /topups/agent-cash`; catalog `GET /catalog/billers`, admin catalog/promotion CRUD `/admin/...`; config/reports `GET/PATCH /admin/config/:key`, `GET /admin/reports/daily-totals`; support `GET /support/payments/:reference`, `POST /support/accounts/:id/block|unblock`; audit `GET /audit-logs`; billing `GET /billers`, `POST /quotes`; payments `POST /payments`; callbacks `POST /callbacks/topupnet` (public, HMAC); reconciliation `POST /reconciliation/settlements/:billerCode` (ADMIN/FINANCE_ANALYST) | `src/**/**/*.controller.ts` |
| Bootstrap | Nest app with `ConfigModule` global (`configuration`, `validateEnv`), shutdown hooks, global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`, custom ValidationError), `HttpExceptionFilter`, `SerializationInterceptor`; listens on `API_PORT`/`port` default 3000 at `0.0.0.0` | `src/main.ts`, `src/app.module.ts` |
| Modules | `DatabaseModule`, `AuditModule`, `AccountsModule`, `LedgerModule`, `IdempotencyModule`, `WalletsModule`, `AuthModule`, `CatalogModule`, `SystemConfigModule`, `SupportModule`, `BillerIntegrationModule.forRoot()`, `BillingModule`, `PaymentsModule` | `src/app.module.ts` |
| Auth/RBAC | Real OTP registration, scrypt password hashing, JWT access/refresh tokens with revocation, role guards; `TODO(auth)` markers remain only for legacy billing/payments placeholder actor/customer resolution | `src/modules/auth/`, `src/common/security/`, `src/modules/payments/`, `src/modules/billing/` |
| Biller adapters | Two integration layers coexist: `src/biller-integration/` protocol adapters (ElectroCo signed REST, AquaCo SOAP, TopUpNet async REST, NetCo CSV) behind `BillerIntegrationModule`, plus legacy `src/integrations/billers/` factory + deterministic stubs used by Issue #27/#28 billing/payments (NetCo batch-safe) | `src/biller-integration/`, `src/integrations/billers/` |
| Persistence | TypeORM entities for all implemented modules, migrations under `src/database/migrations/`; `synchronize: false`; ledger/audit append-only triggers; wallet balances derived only from ledger | `src/database/typeorm.config.ts`, migrations |
| Mock billers | Compose services `mock-electroco`, `mock-aquaco`, `mock-topupnet`, `mock-netco` backed by `docker/mocks/billers/server.js` | `docker-compose.yaml`, `docker-compose.prod.yaml` |
| Tests | 48 suites / 291 tests passing (`--ci --coverage --runInBand`); coverage 62.04% statements / 63.82% lines across runtime TS | `jest.config.js`, `src/**/*.spec.ts`, `test/unit/**` |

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
| D1 | Diagrams describe full target; runtime implements merged domain but not background workers/webhook execution/reconciliation | `docs/design/*.puml` vs `src/` | Treat diagrams as target. Payment domain/persistence/API and biller protocol adapters exist; active timers, callback route execution, notification providers and settlement jobs remain deferred. |
| D2 | Dependencies installed: Nest config/JWT/TypeORM, validation, `decimal.js`, `fast-xml-parser`, `dotenv`, `joi`; no Redis/queue client | `package.json` | Keep `package.json`, lockfile, `node_modules` and imports in sync. Add deps + update `AGENT.md` before implementing jobs. |
| D3 | Real TypeORM migrations exist for all implemented modules; Compose migration wrapper also remains | `src/database/migrations/`, `scripts/run-migrations.js` | Keep migrations backward compatible (expand/contract) and idempotent where they share tables across slices. |
| D4 | Implemented tables: `accounts`, `wallets`, `ledger_entries`, `audit_logs`, `otp_challenges`, `auth_credentials`, `refresh_tokens`, `idempotency_keys`, `billers`, `biller_services`, `biller_input_fields`, `promotions`, `system_configurations`, plus payment-side `payments`, `payment_transitions`, `requery_schedules`, `biller_callbacks`, `bill_quotes` | `src/database/migrations/` | Remaining target-only tables: notifications, settlement files, reconciliation discrepancies (`FR-27` refunds deferred). Preserve append-only constraints and canonical columns. |
| D5 | NFR-11 mock billers present in Compose as biller-named `mock-*` services | `docker-compose.yaml`, `docker-compose.prod.yaml`, `docker/mocks/billers/server.js` | Keep mock services confined to Compose; production integration code stays in `src/biller-integration/`. |
| D6 | Protocol conflict in diagrams; requirements authoritative: AquaCo SOAP/XML, ElectroCo v2 signed REST/piasters, TopUpNet async REST, NetCo CSV | `docs/design/use-case.puml` vs architecture docs | Follow requirements and `src/biller-integration/` contracts. |
| D7 | Startup secret validation implemented via `ConfigModule.validate` + `validateEnv`; legacy Joi `envValidationSchema` retained for compatibility tests | `src/config/env.validation.ts`, `src/app.module.ts` | Never log secret values; `CHANGE_ME`/missing required secrets fail fast. |
| D8 | Auth/RBAC/JWT is implemented for main modules; legacy billing/payment placeholders still use `TODO(auth)` actor/customer IDs | `src/modules/auth/`, `src/modules/billing/`, `src/modules/payments/` | Use authenticated principal where available; complete placeholder migration without breaking existing endpoints/tests. |
| D9 | TopUpNet HMAC callback endpoint execution not yet implemented; callback entity + HMAC helper exist | `src/modules/payments/entities/biller-callback.entity.ts`, `src/biller-integration/shared/signing/` | Verify `X-Signature` against raw body, `401` invalid, dedup `200`, unknown `404` before exposing webhook. |
| D10 | Active workers/timers are deferred; schedules persist in PG `requery_schedules` and account blocks in `accounts.blocked_until` | `src/modules/payments/persistence/typeorm-requery.gate.ts`, `src/modules/fraud/fraud-check.gate.ts` | Keep schedule/block state restart-safe in PG; Redis only transports work. |
| D11 | Notification providers are `NoopNotificationGate`; retry timings target-only | `src/modules/payments/integration/noop-notification.gate.ts` | Provider outage must never change payment state. |
| D12 | CI still does not run the 8 hard cases, load tests or reconciliation tests; coverage is below the NFR-6 70% domain coverage target across all runtime files | `.github/workflows/ci.yml`, coverage summary | Add hard-case and threshold coverage in CI when those features land; do not claim NFR-6/CI full coverage yet. |
| D13 | Local Node version may differ from container Node 22 | workspace vs `Dockerfile`, `package.json` | Use Node 22 for parity. |
| D14 | Duplicate diagram copies exist under `stitch/stitch/` | file listing | Treat `docs/design/` as canonical. |
| D15 | Reconciliation pipeline/reporting is target-only; daily totals report endpoint exists | `src/modules/system-config/`, docs | Never auto-fix discrepancies; `Unknown` refund only after confirmed non-receipt. |

---

## 3. Directory & Module Map

### 3.1 Current Tree (actual)

```text
.
├── src/
│   ├── main.ts                  # bootstrap: validate env, shutdown hooks, ValidationPipe, filter, interceptor, API_PORT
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
│   │   └── fraud/               # fraud chain + persistence gate
│   └── cli/bootstrap-admin.ts
├── docker/mocks/billers/server.js
├── scripts/run-migrations.js, scripts/smoke-test.sh
├── test/setup/jest.setup.ts, test/support/test-support.ts, test/unit/...
├── docs/ (requirements.md, design/*.puml, Report.*)
├── .github/workflows/ci.yml, cd.yml
├── Dockerfile, docker-compose*.yaml, deploy.sh
├── package.json, package-lock.json, jest.config.js, tsconfig*.json
└── AGENT.md
```

**Shared persistence mapping decisions from the merge:** `billing/entities/{biller,biller-input-field,promotion}.entity.ts` re-export canonical catalog entities; `payments/entities/idempotency-key.entity.ts` re-exports canonical main `IdempotencyKeyEntity`; `AccountEntity`, `WalletEntity`, `AuditLogEntity`, `LedgerEntryEntity` are canonical main-shaped entities extended only with additive `payment_id` / payment-audit compatibility.

---

## 4. Core Workflows & State Management

### 4.1 Authentication & Authorization

- Roles: `CUSTOMER`, `AGENT`, `ADMIN`, `SUPPORT`, `FINANCE_ANALYST`, `AUDITOR`.
- JWT access + refresh secrets, token version revocation; guards on `/admin/*`, `/support/*`, `/accounts/:id/verification`, `/wallet`/top-up and audit routes.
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
8. Cache result under idempotency key; notification is no-op port currently.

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

- Velocity: >5 distinct `Initiated` requests / 60 s -> 6th rejected and 10-minute account block; agent traffic exempt; timer execution deferred.
- Single payment 5.00-10,000.00; daily principal Basic 5,000 / Verified 30,000; daily top-ups Basic 30,000 / Verified 100,000.
- Consumption/restoration derived from immutable payment rows (not mutable counters); fees excluded.

### 4.7 Background Jobs & Callbacks (deferred portions)

- Re-query schedules at 1/5/15 min are persisted on `Unknown` and cancelled on completion/refund; worker execution deferred.
- TopUpNet-only callback endpoint HMAC verification (`X-Signature`, raw body) deferred; invalid -> 401, duplicate -> 200 no-op, unknown -> 404, valid resolves Unknown -> Completed or Failed -> Refunded.
- Notification retry 10 s/45 s/2.5 min deferred; no-op notification port wired.
- NetCo batch CSV upload/result and nightly reconciliation deferred.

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
- Coverage `collectCoverageFrom`: `src/**/*.ts` excluding specs, `main.ts`, `database/migrations/**`.
- Current local result: 49 suites / 292 tests passing; coverage 66.29% statements / 67.71% lines.
- NFR-6 target >=70% domain coverage and 8 hard-case automated tests; CI currently lint/build/test/compose smoke. Add hard-case/integration tests as features complete; do not claim full NFR coverage yet.

### 5.3 Configuration & Secrets

- Copy `.env.example` -> `.env`; `CHANGE_ME` placeholders must be replaced; never commit `.env`.
- Required env validated by `validateEnv`: DB fields, `CARD_TEST_PANS` (>=2), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`; placeholder secrets rejected; `BUSINESS_TIMEZONE` defaults `Africa/Cairo` and validated.
- Biller/HTTP/mock settings from `.env.example`; Compose overrides DB host and injects service URLs/timezones.
- Runtime config in `system_configurations`; core rules static.

### 5.4 Git / CI Discipline

- CI gate: `npm ci -> lint -> build -> test --coverage`, production image build, compose config, stack smoke, `/health`.
- CD parked (`workflow_dispatch`); do not assume automatic deploys. Dependabot updates npm/Docker/Compose/Actions weekly.
- Branch workflow: do not push until explicitly approved with target branch.

---

## 6. Build, Run, Test, Deploy

### 6.1 Local (Node)

```bash
npm ci
npm run lint
npm run build
npm test -- --ci --coverage --runInBand
cp .env.example .env     # set DB_PASSWORD / JWT secrets / biller keys
npm run migration:run    # TypeORM CLI via src/database/data-source.ts
npm run start:dev        # Nest watch; API_PORT default 3000
npm run build && npm run start:prod
```

Health: `GET http://localhost:3000/health` -> `{"status":"ok","uptime":...}`.
API surfaces: see §1.3. `TODO(auth)` placeholder payer/customer IDs remain for legacy billing/payments flows.

### 6.2 Docker Compose

```bash
cp .env.example .env
docker compose up -d --build --wait
curl http://localhost:3000/health
docker compose down -v
```

Services: `api`, `migrate` (profile `migrate`), `postgres` 16, `redis` 7, `mock-electroco`, `mock-aquaco`, `mock-topupnet`, `mock-netco`. Migration runner: `docker compose run --rm migrate` (`node scripts/run-migrations.js prod`).

### 6.3 Production / Server

Production image uses non-root `node`, `tini`, healthcheck, resource limits; Compose overrides via `docker-compose.prod.yaml` / `docker-compose.deploy.yaml`; `deploy.sh` dumps pre-migration, runs migrations, starts API, supports confirm/rollback of image only (schema not rolled back, so migrations must be expand/contract). Lock/state files `.candidate_image`, `.good_image`, `.deploy.lock`, dumps under `${BACKUP_DIR}`.

### 6.4 CI/CD Commands (reference)

CI `.github/workflows/ci.yml` active on push/PR; CD `.github/workflows/cd.yml` manual only.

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
11. **CI/CD:** CD intentionally parked; enabling requires secrets/environments + AGENT.md update.
12. **Schema sharing:** billing/catalog and payment/API idempotency entities are intentionally unified; keep one canonical TypeORM mapping per table and keep migration compatibility patches (`IF NOT EXISTS` / additive columns) aligned.
13. **Diagrams:** `docs/design/` canonical; do not silently edit `stitch/stitch/` copies.

---

## 8. Changelog / Living Architecture Log

Append a new row for every architectural/dependency/API/schema/directory/workflow change. Keep newest first.

| Date (UTC) | Agent / Author | Change | Files |
|---|---|---|---|
| 2026-12-17 | OpenCode | Fixed full-stack Docker/Compose startup and runtime payment wiring: injected symbol tokens into `PaymentOrchestrator` with `useExisting` mappings in `PaymentsModule`, added module-metadata DI regression test, and added `.gitattributes` (`*.sh` LF) so smoke scripts run on Windows. Verified production image build, `docker compose config`, fresh Compose wait with all services healthy, smoke script, full migrations on fresh DB and main-only upgrade path, plus live auth/card top-up/quote/payment/ledger/idempotency replay flow. Final checks: lint, build, 49 suites / 292 tests, coverage 66.29% statements / 67.71% lines. Nothing pushed. | `src/modules/payments/orchestration/payment-orchestration.ts`, `src/modules/payments/payments.module.ts`, `src/modules/payments/payments.module.di.spec.ts`, `.gitattributes`, `AGENT.md` |
| 2026-12-17 | OpenCode | Merged `origin/main` (`c22b2fe`) into `moaz`: merged package deps/scripts and lockfile, combined `AppModule`/bootstrap config and validation APIs, unified `Money` APIs, canonicalized shared entities (Account/Wallet/AuditLog/LedgerEntry/IdempotencyKey) and entity re-exports, preserved both billing-stub and protocol biller integration stacks. Reconciled overlapping migrations to canonical main schema plus additive payment tables/columns/triggers (`payment_id`, `idempotency_keys.created_at`, widened idempotency status check) and made main migrations `IF NOT EXISTS`/trigger-recreate safe. Verification: lint, build, 48 suites / 291 tests, coverage 62.04% statements / 63.82% lines. Nothing pushed. | `package.json`, `package-lock.json`, `jest.config.js`, `src/app.module.ts`, `src/main.ts`, `src/config/env.validation.ts`, `src/common/money/money.ts`, `src/database/typeorm.config.ts`, `src/database/data-source.ts`, `src/database/migrations/*`, `src/modules/{accounts,audit,billing,idempotency,ledger,payments,wallets}`, `AGENT.md` |
| 2026-12-17 | OpenCode | Fixed full-stack Docker startup: `AuthModule` constructs `ScryptPasswordHasher` via factory; provided `SystemClock`/`CLOCK_PORT` in Catalog/SystemConfig/Ledger modules and imported AccountsModule into LedgerModule. Verified image build, Compose wait, smoke, migrations, lint/build and 192 unit tests at that integration point. | `src/modules/auth/auth.module.ts`, `src/modules/catalog/catalog.module.ts`, `src/modules/system-config/system-config.module.ts`, `src/modules/ledger/ledger.module.ts` |
| 2026-12-17 | OpenCode | Merged `main` with `feat/biller-catalog-admin-support-reports` into integration branch; combined AppModule wiring, env, scripts, deps, Jest roots/build excludes, then Issue 1 catalog/config/support/reports scope: catalog/admin/promotion CRUD, runtime config/report endpoints, support payment/account actions, migration `1765400004000`, guards/audit actions. Later main merge added auth/accounts/wallets/ledger/idempotency/support and biller protocols. | `src/modules/{catalog,system-config,support,auth,accounts,wallets,ledger,idempotency}/`, `src/biller-integration/`, `docker/mocks/billers/server.js`, migrations |
| 2026-12-15 | OpenCode (Issue #28 Phases B/C) | Implemented payment persistence and API wiring: additive payment migration (wallets, ledger/payments, payment_transitions, idempotency_keys composite, requery_schedules, biller_callbacks, audit), append-only triggers, ledger-derived balances, transaction-scoped adapters, `POST /payments`, `BillerAdapter.pay/queryStatus` stubs, persisted 1/5/15-minute requery rows, velocity blocks, no-op notification port. Active workers/webhook/providers/reconciliation deferred. | `src/database/migrations/1710000001000-AddPaymentSchema.ts`, `src/modules/{payments,fraud,ledger,audit,wallets}/`, `src/integrations/billers/` |
| 2026-12-15 | OpenCode (Issue #28 Phase A) | Added pure payment domain: immutable state machine, fraud chain, composite-key idempotency, Cairo date helper, orchestrator with narrow ports + unit tests. | `src/common/time/`, `src/modules/fraud/`, `src/modules/payments/` |
| 2026-12-15 | OpenCode (Issue #27) | Implemented FR-7/FR-8/FR-16 billing slice: `Money`, fee strategies, Cairo promotions, 7-day quotes, biller catalog + stubs, `GET /billers`, `POST /quotes`, schema migration, fail-fast env validation, global ValidationPipe. | `src/common/money/`, `src/config/`, `src/database/`, `src/integrations/billers/`, `src/modules/{accounts,billing}/` |
| 2026-12-11 | OpenCode | Created `AGENT.md`; documented architecture from PlantUML diagrams + requirements, mapped skeleton, discrepancies and invariants. | `AGENT.md` |
