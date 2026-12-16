# AGENT.md — PayLink Architectural Source of Truth

> ## ⚠️ AGENT MAINTENANCE RULE (MANDATORY — READ BEFORE ANY TASK)
>
> **Before finishing any task that modifies system architecture, adds/removes dependencies, alters APIs or database schemas, changes directory structure, or updates core workflows, you MUST update `AGENT.md` to reflect those changes and append a brief entry to the [Changelog](#8-changelog--living-architecture-log).**
>
> This applies to **you and every future agent**. Do not leave `AGENT.md` out of sync with the codebase. If a change makes a statement in this file false, fix it in the same task. Architectural change without an `AGENT.md` update is an incomplete task.

**Repository state as of 2026-12-15:** Phase 1 DevOps skeleton + Issue #27 billing slice (FR-7/FR-8/FR-16) + Issue #28 Phases A–C (pure domain, payment-side persistence, `POST /payments`, stub pay/status adapters). The runtime HTTP API now implements `GET /`, `GET /health`, `GET /billers`, `POST /quotes`, and `POST /payments`. TypeORM/PostgreSQL persists 13 of the 17 ERD entities, including append-only ledger/audit, ledger-derived wallet balances, composite idempotency, transitions and 1/5/15-minute re-query schedules. Active timers/workers, TopUpNet HMAC webhook, SMS/push providers, settlement reconciliation, admin config and real auth/RBAC remain **deferred/specification only**. See [§2.6 Discrepancies](#26-diagram--code-discrepancies-must-reconcile).

**Source-of-truth precedence:** `docs/requirements.md` (business rules / acceptance criteria) → `docs/design/*.puml` (target structure) → `src/` (what actually runs today). When claims conflict, follow the higher source for intent, describe actual behavior from `src/`, and log the conflict in §2.6.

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

PayLink is an Egyptian bill-payment and digital-wallet backend (comparable to Fawry / Vodafone Cash). Customers and agents pay utility bills from a wallet; money must be correct, auditable, and resilient under load. Primary reference: `docs/requirements.md` (canonical requirements) and `docs/Report.md` (final report pack).

**Billers / formats (per requirements):**

| Biller | Domain | Integration style | Notes |
|---|---|---|---|
| ElectroCo | Electricity | REST/JSON (change request v2: renamed fields, piasters, signed requests) | 10 s live timeout |
| AquaCo | Water | SOAP-style XML | 10 s live timeout |
| TopUpNet | Mobile top-up | Async REST/JSON + HMAC callbacks | 10 s live timeout; only biller with callbacks |
| NetCo | Internet | Daily CSV batch | Optional; no 10 s timeout; stays `FundsHeld` until CSV upload |

**Business goals:** no double charges, no negative balances, no silent balance edits, 100% audit coverage, exact EGP arithmetic, per-biller isolation, adding a biller touches only the biller adapter + config, >=100 payments/s sustained for 60 s, >=70% domain coverage, 27 active user stories (FR-27 post-completion refunds **deferred**).

**Core non-negotiable rules (fixed, not runtime-editable):** 40% agent commission on `Completed`, 10-second biller timeout, velocity >5 distinct `Initiated` requests / 60 s → 10-minute block, re-query at 1/5/15 min, notification 1 initial + 3 retries, immutable ledger/audit, `Unknown` never auto-refunded.

### 1.2 Tech Stack

| Layer | Technology | Evidence |
|---|---|---|
| Runtime | Node.js >=22, TypeScript 5.6 | `package.json:53-55`, `tsconfig.json` |
| Framework | NestJS 10 (`@nestjs/common`, `core`, `platform-express`) | `package.json:17-23` |
| Persistence | PostgreSQL 16 (source of truth) + TypeORM 0.3 / `pg` 8 | `docker-compose.yaml`, `src/app.module.ts`, `src/database/data-source.ts`, migration `1710000000000` |
| Config / validation | `@nestjs/config` 3 + Joi 17; fail-fast on empty/`CHANGE_ME` secrets | `src/config/env.validation.ts`, `src/app.module.ts` |
| Queue layer (target) | Redis 7 (AOF, `noeviction`; **not** source of truth) | `docker-compose.yaml:86-100`, `.env.example:18-21` |
| Container | Docker + Compose >=2.24, multi-stage Node 22.23.5 Alpine | `Dockerfile`, `docker-compose*.yaml` |
| Tests | Jest 30 + ts-jest | `package.json:35-52` |
| Lint | ESLint 8 + `@typescript-eslint` | `.eslintrc.js` |
| CI/CD | GitHub Actions (CI active; CD parked) | `.github/workflows/ci.yml`, `.github/workflows/cd.yml` |

**Money:** EGP only, `DECIMAL(19,2)` / decimal value object, rounding `HALF_UP`, **never floating point** (`docs/requirements.md` NFR-9; `docs/design/domain-class.puml:445-448`). Implemented as `src/common/money/money.ts` (bigint fixed-scale, no external decimal dependency); fee strategies/quotes use it.

### 1.3 Current Implementation Reality

| Area | State | Evidence |
|---|---|---|
| HTTP API | `GET /`, `GET /health`, `GET /billers`, `POST /quotes`, and Issue #28 `POST /payments` (idempotent orchestration with `TODO(auth)` actor resolution) | `src/app.controller.ts`, `src/modules/billing/billing.controller.ts`, `src/modules/payments/payments.controller.ts` |
| Bootstrap | Nest app listens on `PORT` (default 3000) at `0.0.0.0`; global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) | `src/main.ts` |
| Modules | `AppModule` imports `ConfigModule` (global, Joi validation), `TypeOrmModule.forRootAsync`, `BillingModule`, `PaymentsModule`; payment ports are wired to transactional TypeORM/ledger/audit adapters | `src/app.module.ts`, `src/modules/payments/payments.module.ts` |
| Issue #28 Phases A–C | Pure state machine/fraud/idempotency/orchestrator plus transactional persistence adapters, `POST /payments`, biller `pay`/`queryStatus` stubs, persisted re-query schedules, and append-only ledger/audit | `src/modules/payments/`, `src/modules/fraud/`, `src/modules/ledger/`, `src/modules/audit/`, `src/modules/wallets/`, `src/common/time/` |
| Database | TypeORM + `pg` wired; additive migrations create 13 tables (5 billing + 8 payment-side); `synchronize: false`. Ledger/audit have DB triggers rejecting UPDATE/DELETE; wallets have no balance columns | `src/database/data-source.ts`, `src/database/migrations/`, `src/modules/**/entities/` |
| Redis/queues | **No** Redis client or queue code; Redis only in Compose | `docker-compose.yaml:86-100` |
| Biller adapters | `BillerAdapter` interface (inquire/pay/queryStatus) + factory + deterministic stubs; NetCo rejects live pay/status so it stays `FundsHeld` until batch upload; real protocol clients still TODO | `src/integrations/billers/` |
| Auth/RBAC/HMAC | **None**; secrets validated at startup but no guards/roles/signature verification. Billing and payment endpoints are open with `TODO(auth)` markers; actor/payer IDs still come from request placeholders | `.env.example`, `src/config/env.validation.ts`, `src/modules/billing/billing.controller.ts`, `src/modules/payments/payments.controller.ts` |
| Test suite | 21 suites / 101 tests (money, Cairo date, fees, promotions, quotes, billing, fraud + fraud gate, payment state/idempotency/orchestration, ledger wallet gate, payment unit-of-work, migration, payment controller/service, biller stubs, env/skeleton) | `npx jest --runInBand` |
| Mock billers | Stub adapters in-process; **no mock biller Compose services** yet (NFR-11 / FR-15 still open) | `src/integrations/billers/stub-biller.adapter.ts` |
| Local state | `node_modules`/`dist` created locally (gitignored); `.env` still absent locally | workspace check |

---

## 2. Architecture & Data Flow

### 2.1 Diagram Index

All design sources are PlantUML in `docs/design/` (copies also exist under `stitch/stitch/`):

| Diagram | File | Purpose |
|---|---|---|
| Comprehensive architecture | `docs/design/Architecture Diagram.puml` | 5 architectural styles + external systems + PG boundary |
| Styles & module responsibilities | `docs/design/Architectural Styles & Module Responsibilities.puml` | Style-to-component mapping |
| Runtime relations & data flow | `docs/design/Runtime Component Relations & Data Flow.puml` | Six numbered runtime flows |
| Domain class model | `docs/design/domain-class.puml` | Entities, state handlers, adapters, strategies, fraud chain |
| ER database | `docs/design/er-database.puml` | 17-entity relational schema + invariants |
| Pay-bill sequence | `docs/design/sequence-pay-bill.puml` | Happy path, idempotency, hold, biller outcomes |
| Refund sequence | `docs/design/sequence-refund.puml` | `Failed → Refunded` atomic release + notifications |
| Payment state machine | `docs/design/state-payment.puml` | 8 states, legal transitions, final states |
| Use cases | `docs/design/use-case.puml` | Actors, UC packages, include/extend |

### 2.2 Architectural Styles (synthesized)

1. **Web Services / edge** — stateless REST for mobile/agent, webhook ingress, outbound HTTP clients. Target routes: `/payments`, `/quotes`, `/wallets`, `/topups`, `/admin/*`, `/support/*`, `POST /webhooks/billers/topupnet`.
2. **Pipe-and-Filter** — fail-fast pre-payment verification; webhook verification; nightly settlement reconciliation.
3. **Layered (N-tier)** — Controller → Domain/Orchestration → Repository, with ACID + row-level locking and ledger-derived balances.
4. **Event-Based / Plug-in** — `BillerAdapter` contract behind a factory/facade; one adapter per biller; 10 s timeout isolation.
5. **Messaging** — durable queues/timers for re-query, velocity unblock, notification retries; state persisted in PostgreSQL so Redis can be flushed/rebuilt.

### 2.3 Target Component Diagram (Mermaid)

```mermaid
flowchart TB
  M["Mobile App Client"]
  T["Agent Terminal"]

  subgraph EDGE["1. Web Services edge (target)"]
    API["REST API / Gateway<br/>/payments /quotes /wallets /topups<br/>/admin/* /support/*"]
    WH["Webhook endpoint<br/>POST /webhooks/billers/topupnet"]
  end

  subgraph PIPE["2. Pipe-and-Filter (target)"]
    PRE["Pre-payment pipeline<br/>Auth/RBAC -> idempotency -> decimal/limits<br/>-> fraud/velocity -> balance/daily limit"]
    WP["Webhook pipeline<br/>HMAC-SHA256 -> dedup -> forward"]
    RECON["Nightly reconciliation<br/>parse -> dedup -> match ledger -> flag -> audit"]
  end

  subgraph CORE["3. Layered core (target)"]
    CTRL["Controllers / DTO validation"]
    DOM["Domain & payment orchestrator<br/>state machine, fees, commission, fraud"]
    REPO["Repositories<br/>ACID + row locks, append-only ledger/audit"]
  end

  subgraph BILLER["4. Biller isolation boundary (target)"]
    FAC["BillerAdapterFactory / Facade"]
    ELE["ElectroCo v2 adapter"]
    AQU["AquaCo adapter"]
    TOP["TopUpNet adapter"]
    NET["NetCo batch adapter"]
  end

  subgraph ASYNC["5. Messaging (target)"]
    Q["Durable queue"]
    RQ["Re-query scheduler<br/>1m / 5m / 15m"]
    VT["Velocity unblock timer<br/>10m"]
    NQ["Notification retry queue"]
  end

  PG[("PostgreSQL 16<br/>source of truth")]
  RD[("Redis 7<br/>transient queues only")]
  EXT["External biller APIs"]
  SMS["SMS / Push provider"]
  SF["Settlement files"]

  M --> API
  T --> API
  M --> WH
  API --> PRE --> CTRL --> DOM
  WH --> WP --> DOM
  DOM --> REPO --> PG
  DOM --> FAC
  FAC --> ELE --> EXT
  FAC --> AQU --> EXT
  FAC --> TOP --> EXT
  FAC --> NET --> EXT
  DOM --> Q
  Q --> RQ --> FAC
  Q --> VT --> REPO
  Q --> NQ --> SMS
  SF --> RECON --> REPO
  Q -. optional transport .-> RD
```

### 2.4 End-to-End Data Flows

| # | Flow | Path (target) | Key guarantees |
|---|---|---|---|
| 1 | Client payment | Client → REST → pre-payment filters → controller → orchestrator → repositories → PostgreSQL | Idempotency check first; auth/RBAC; decimal + limits; audit + hold in one TX |
| 2 | Biller execution | Orchestrator → biller facade → adapter → outbound HTTP → biller | Per-biller isolation; 10 s timeout on live billers; unique biller reference |
| 3 | Webhook callback | TopUpNet → webhook edge → verify HMAC + dedup → domain state transition | Invalid sig `401`; duplicate `200` no-op; unknown ref `404`; callbacks TopUpNet-only |
| 4 | Async timers | Domain → durable queue → re-query / velocity / notification workers → persistence/provider | Persisted due times survive restart; exactly-once intent; Redis flush recoverable from PG |
| 5 | Reconciliation | Settlement file source → nightly pipeline → match ledger → discrepancy/audit writes | All billers; dedupe file hashes; never auto-refund `Unknown` without confirmed non-receipt |
| 6 | Admin/support | REST → RBAC → repositories | Runtime fee/limit edits audited; support read-only history + block/unblock with reason |

### 2.5 Service Boundaries & Invariants

- **Biller isolation boundary (NFR-4):** adding/changing a biller may touch only the biller integration module + configuration. No changes in accounts, wallet, payment orchestration, fraud, ledger, or notification modules.
- **PostgreSQL is the source of truth.** Ledger, audit, idempotency, timers/schedules, notifications, runtime config live in PG. Redis is a transport/queue convenience; after a flush the app must rebuild work from PG (`docker-compose.yaml:89-92`).
- **Transaction boundary:** one `PaymentUnitOfWork` shares an `EntityManager` with every payment port, so payment rows, transitions, ledger entries and audit records commit atomically. Daily-limit consumption is derived from immutable payment rows, not a mutable counter (`docs/requirements.md` FR-25).
- **Ledger invariant:** `wallets` has no mutable balance columns; `available`/`held` = `SUM(ledger_entries.amount)` grouped by bucket. Repositories expose no update/delete paths and PostgreSQL triggers reject direct mutation (`docs/design/er-database.puml:244-249`).
- **Final states:** `Completed`, `Rejected`, `Refunded` are immutable. `Failed` is transient (pre-refund), not final.
- **Unknown:** funds stay held; customer sees “Sent / Processing”; no direct `Unknown → Refunded` edge; resolution only via re-query/callback/settlement evidence.

### 2.6 Diagram ↔ Code Discrepancies (MUST reconcile)

| # | Discrepancy | Evidence | Agent guidance |
|---|---|---|---|
| D1 | Diagrams describe full domain; runtime is still partial (Issue #27 billing slice + Issue #28 Phases A–C payment slice added) | `docs/design/*.puml` vs `src/` | Treat diagrams as target spec. HTTP now has `POST /payments` plus async/worker/webhook/admin gaps; the payment state machine/fraud/idempotency/orchestration are wired to persistence but active timers, callbacks, notifications and reconciliation remain target-only. |
| D2 | Persistence/validation deps now installed; **queue deps still absent** | `package.json`: `@nestjs/config`, `@nestjs/typeorm`, `typeorm`, `pg`, `class-validator`, `class-transformer`, `joi`, `dotenv` | Redis/queue client still a future slice; add deps and update `AGENT.md` before implementing jobs. |
| D3 | Migration scripts now real (compiled TypeORM CLI) | `package.json` `migration:run` / `migration:run:prod`; `src/database/data-source.ts` | Keep migrations backward compatible (expand/contract; see `deploy.sh:66-68`). |
| D4 | ERD defines 17 entities; 13 tables implemented after Issue #28 Phase B (5 billing + 8 payment-side), no `biller_services` table yet | `src/database/migrations/`; `BillingService.toDefinition()` uses seeded service mapping | Remaining 4 ERD entities are target-only: `notifications`, `settlement_files`, `reconciliation_discrepancies`, `system_configurations`. Additive extensions: `payment_transitions.actor_id` and `idempotency_keys.created_at` preserve Phase A domain data. |
| D5 | NFR-11 requires Compose to start “3 mock billers”; Compose starts only api/migrate/postgres/redis | `docs/requirements.md` NFR-11, `docker-compose.yaml` | Add mock biller services before claiming NFR-11 satisfied. `README.md:3-12` correctly calls the current stack a foundation. |
| D6 | Biller protocol conflict: use-case says AquaCo **SOAP/XML**, ElectroCo **REST/JSON**; architecture docs say AquaCo **REST/JSON** and ElectroCo **v2 signed/piasters** | `docs/design/use-case.puml:99-102` vs `docs/design/Architectural Styles & Module Responsibilities.puml:49-50`, `docs/design/Architecture Diagram.puml:23,69-70,83-84` | Requirements/stakeholders (§2, `docs/requirements.md`) are authoritative: AquaCo SOAP/XML, ElectroCo v2 signed REST/piasters, TopUpNet async REST, NetCo CSV. Correct diagrams when implementing. |
| D7 | Startup secret validation now implemented via `ConfigModule` + Joi (missing/`CHANGE_ME` secrets fail fast); auth/HMAC still absent | `.env.example:8`, `src/config/env.validation.ts`, `src/app.module.ts` | Do not log secret values. Guard/HMAC work is tracked in D8. |
| D8 | JWT/HMAC secrets exist in env but no auth/RBAC/HMAC implementation; Issue #27 and Issue #28 endpoints are intentionally open with `TODO(auth)` | `.env.example`; `src/modules/billing/billing.controller.ts`; `src/modules/payments/payments.controller.ts`; DTO `customerId`/`payerId` placeholders | Implement guards, role decorators, and signature verification before exposing protected/admin routes; do not step on auth/accounts slice. |
| D9 | CI does not test the 8 hard cases, coverage threshold, load, or reconciliation | `.github/workflows/ci.yml:43-90` (lint/build/unit/compose smoke only); Trivy runs only in parked CD | Add the required tests to CI when code exists; update this row. |
| D10 | Local Node is v24; container/engine target Node 22 | workspace `node --version` vs `Dockerfile:10`, `package.json:53-55` | Use Node 22 for parity or update both deliberately. |
| D11 | `docs/design` and `stitch/stitch` contain duplicate diagram copies; an extra `Architecture Diagram.puml` exists only in repo docs | file listing | Treat `docs/design/` as canonical; avoid editing both copies silently. |
| D12 | Use-case diagram labels TopUpNet as a live biller and a callback actor; NetCo batch optional | `docs/design/use-case.puml:86-103` | Preserve distinction: TopUpNet is the only callback source; NetCo is batch-only. |
| D13 | Issue #28 ports are now wired to persistence/API, but active workers, HMAC webhook, notification providers and settlement reconciliation are still absent | `src/modules/payments/payments.module.ts`, `src/modules/payments/persistence/`, `src/integrations/billers/` vs `docs/design/er-database.puml`, `sequence-pay-bill.puml` | Keep using the narrow ports rather than duplicating orchestration rules. Persisted re-query rows are written on `UNKNOWN`; executing timers, TopUpNet webhook and SMS/push providers remain deferred for this issue. |

---

## 3. Directory & Module Map

### 3.1 Current Tree (actual)

```text
.
├── src/                              # runtime code
│   ├── main.ts                       # bootstrap; global ValidationPipe; PORT env; 0.0.0.0
│   ├── app.module.ts                 # ConfigModule + TypeOrmModule + BillingModule
│   ├── app.controller.ts             # GET / and GET /health
│   ├── app.service.ts                # greeting + HealthResponse
│   ├── app.controller.spec.ts        # skeleton smoke tests
│   ├── config/                       # env.validation.ts (Joi fail-fast), app.config.ts
│   ├── common/
│   │   ├── money/                    # Money value object + spec
│   │   └── time/                     # Cairo business date helper + spec
│   ├── database/
│   │   ├── data-source.ts            # TypeORM CLI data source (compiled migration runner)
│   │   └── migrations/               # billing baseline + AddPaymentSchema1710000001000
│   ├── integrations/billers/         # BillerAdapter (inquire/pay/queryStatus), factory, stubs
│   └── modules/
│       ├── accounts/entities/        # minimal AccountEntity for FK integrity
│       ├── audit/                    # append-only audit repository/gate/entity
│       ├── billing/                  # entity/DTO/controller/service/module + specs
│       │   └── fees/ promotions/ quotes/ billers/   # domain rules + specs
│       ├── fraud/                    # fraud chain + persistence gate + specs
│       ├── ledger/                   # append-only ledger repository, derived balances, wallet gate
│       ├── payments/                 # state machine, idempotency, orchestrator, API + specs
│       │   ├── state/ idempotency/ orchestration/
│       │   ├── entities/ persistence/ integration/ dto/
│       │   └── payments.module.ts / payments.controller.ts / payments.service.ts
│       └── wallets/entities/         # wallet identity only (no balance columns)
├── docs/
│   ├── requirements.md               # canonical 28 FRs (FR-27 deferred), 12 NFRs, decisions
│   ├── design/*.puml                 # 9 PlantUML sources (see §2.1)
│   ├── Report.md / Report.pdf        # final report pack
│   └── prompt-log.md                 # AI prompt/decision log
├── .github/workflows/ci.yml          # active gate: lint/build/test/docker/compose smoke
├── .github/workflows/cd.yml          # parked (workflow_dispatch) build/scan/push/deploy/rollback
├── .github/dependabot.yml            # weekly npm/docker/compose/actions updates
├── Dockerfile                        # stages: base → deps → dev → build → prod-deps → production
├── docker-compose.yaml               # dev: api + migrate profile + postgres + redis
├── docker-compose.prod.yaml          # prod override: prod target, limits, backup sidecar
├── docker-compose.deploy.yaml        # server override: prebuilt image by digest
├── docker-compose.tools.yaml         # dev-only pgAdmin
├── deploy.sh                         # server deploy/confirm/rollback with pre-migration dump
├── package.json / package-lock.json  # scripts + deps
├── tsconfig.json / tsconfig.build.json / nest-cli.json / .eslintrc.js
├── .env.example                      # required env template (never commit .env)
├── README.md                         # run/CI/rollback summary
├── .dockerignore / .gitignore
└── AGENT.md                          # this file
```

### 3.2 Module Map (partially implemented)

Use NestJS module-per-bounded-context. `config/`, `common/money/`, `common/time/`, `integrations/billers/`, `modules/accounts/entities/`, `modules/billing/` (Issue #27), and `modules/fraud/`, `modules/payments/`, `modules/ledger/`, `modules/audit/`, `modules/wallets/entities/` (Issue #28) now exist. Payment persistence, Nest wiring and `POST /payments` are implemented; notifications, workers, callbacks and reconciliation remain target-only.

```text
src/
├── config/                     # env validation, typed config, startup fail-fast
├── common/
│   ├── money/                  # Money value object, EGP decimal helpers (HALF_UP)
│   ├── time/                   # Cairo business date helper (implemented)
│   ├── errors/                 # domain/API error taxonomy (target-only)
│   └── decorators/guards/      # RBAC, current-actor (target-only)
├── modules/
│   ├── accounts/               # registration, verification, block/unblock, RBAC
│   ├── wallets/                # wallet identity only; balances derived from ledger
│   ├── ledger/                 # append-only entries, balance queries (implemented)
│   ├── billing/                # billers, services, input fields, promotions, quotes
│   ├── payments/               # state machine, idempotency, orchestrator, API + persistence (implemented)
│   ├── fraud/                  # account/velocity/single/daily chain + persistence gate (implemented)
│   ├── notifications/          # SMS/push/in-terminal + retry worker (target-only; no-op port wired)
│   ├── reconciliation/         # settlement ingest, discrepancy report (target-only)
│   ├── audit/                  # append-only audit writes (implemented; search target-only)
│   ├── admin/                  # runtime config, daily totals
│   └── support/                # payment search/history, account actions
├── integrations/billers/
│   ├── biller-adapter.interface.ts
│   ├── biller-adapter.factory.ts
│   ├── electroco/ aquaco/ topupnet/ netco/
└── jobs/                       # re-query, velocity unblock, notification, NetCo, recon
```

**Module responsibilities (from diagrams):**

| Module | Responsibility | Key invariants |
|---|---|---|
| Accounts & Wallet | Customer/Agent/Admin/Support/Finance/Auditor; wallet views; top-ups | Customer limits apply even for agent payments; agent wallet is the funding source |
| Biller Catalog | Billers, services, input-field definitions, quotes, promotions | Disabled billers hidden/rejected; in-flight payments continue |
| Payments | Inquiry → quote → pay; strict state machine; idempotency; requery schedules | No illegal transitions; final states immutable; duplicate requests never double-charge |
| Fees & Fraud | Strategy-based fees; chain-of-responsibility checks | `HALF_UP` 2 dp; single-payment check before daily limit; principal excludes fees |
| Biller Integration | One adapter per protocol; factory creation; timeout isolation | Adding/changing a biller touches only this boundary + config |
| Notifications | SMS/push/in-terminal; persisted retries | Provider outage never changes payment state |
| Reconciliation | Nightly per-biller settlement match; discrepancy report | Never auto-fix; `Unknown` refund only with confirmed non-receipt |
| Audit | Append-only money/admin audit | Same TX as movement; denied attempts separate TX; 5-year retention |

---

## 4. Core Workflows & State Management

### 4.1 Authentication & Authorization (target)

- **Roles:** `CUSTOMER`, `AGENT`, `ADMIN`, `SUPPORT`, `FINANCE_ANALYST`, `AUDITOR` (`docs/design/domain-class.puml:88-95`).
- **JWT** via `JWT_SECRET`; role guards on `/admin/*`, `/support/*`, wallet/payment ownership checks. Customer A must never read Customer B's wallet/history (FR-3).
- **Webhook auth:** HMAC-SHA256 `X-Signature` using `BILLER_CALLBACK_HMAC_SECRET`; missing/invalid → `401`, no state change (NFR-7, FR-14).
- **Secrets:** `.env` only, never committed. App must fail fast on empty/`CHANGE_ME` secrets (`.env.example:8`). Never log secrets or card PANs.
- **Idempotency scope:** `(actorId, endpoint, key)`, TTL 24 h; same payload replays original result; different payload or in-flight duplicate → `409 Conflict`; missing key → validation error (FR-10).

### 4.2 Payment State Machine (authoritative)

**Issue #28 status:** the transition matrix is pure immutable domain logic in `src/modules/payments/state/payment-state.ts`, persisted through `payment_transitions` by `TypeOrmPaymentStore`. Transitions are append-only and row-locked on `payments`; no separate HTTP transition endpoint exists.

```mermaid
stateDiagram-v2
  [*] --> Initiated
  Initiated --> FundsHeld: fraud pass + hold principal+fee
  Initiated --> Rejected: fraud fail / insufficient funds / biller disabled
  FundsHeld --> SentToBiller: live call or NetCo CSV uploaded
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
    Funds stay held until evidence resolves the payment.
  end note
```

**Transition matrix (only these are legal):**

| From | To | Trigger |
|---|---|---|
| `Initiated` | `FundsHeld` | Fraud pass + sufficient available funds; hold ledger + consume daily principal |
| `Initiated` | `Rejected` | Fraud fail, insufficient funds, biller disabled/unavailable |
| `FundsHeld` | `SentToBiller` | Live biller call, or NetCo daily CSV uploaded |
| `SentToBiller` | `Completed` | Biller confirms success; capture held; credit commission |
| `SentToBiller` | `Failed` | Biller refuses or amount mismatch |
| `SentToBiller` | `Unknown` | 10 s timeout or malformed response (live billers only) |
| `Unknown` | `Completed` | Re-query success, valid TopUpNet callback, settlement says paid |
| `Unknown` | `Failed` | Re-query/callback/settlement confirms non-receipt |
| `Failed` | `Refunded` | Release full hold; restore daily principal; notify |

**Illegal:** any transition out of `Completed`/`Rejected`/`Refunded`; `Initiated → SentToBiller` (must hold first); `Unknown → Refunded`; `FundsHeld → Completed/Failed` (must be sent for live billers). Log rejected transition attempts.

### 4.3 Pay-a-Bill End-to-End (target)

**Issues #27/#28 shipped:** `GET /billers`, `POST /quotes`, and `POST /payments`. The payment workflow decisions in `src/modules/payments/orchestration/payment-orchestration.ts` are wired through narrow ports to `BillingQuoteGate`, `FraudCheckGate`, `TypeOrmIdempotencyGate`, `TypeOrmPaymentStore`, `LedgerWalletGate`, `TypeOrmAuditGate`, `AdapterBillerPaymentGateway`, `TypeOrmRequeryGate` and `NoopNotificationGate`, all sharing one transaction per request. Active workers, callbacks and notification providers are still deferred.

1. Client sends `POST /payments` with `quoteId`, `idempotencyKey`, payer/customer IDs.
2. **Idempotency gate:** replay cached response (`200`/rejected) or `409` on payload mismatch/in-flight.
3. Re-evaluate fee at payment time (promotions inclusive in `Africa/Cairo`); expired quote (>7 days) or changed total → require new inquiry/re-confirmation, no payment created.
4. Create `Payment` in `Initiated` with principal + fee + total.
5. **Fraud chain:** account status → velocity → single-payment limit (5.00–10,000.00) → daily limit (Basic 5,000 / Verified 30,000 principal, Cairo day). Single-payment check precedes daily.
6. **Hold (atomic TX):** lock wallet, verify `available >= total` (no negative balance under concurrency), write immutable `HOLD` entries (available → held), consume principal against daily limit, write audit, transition `Initiated → FundsHeld`.
7. Transition `FundsHeld → SentToBiller`; NetCo remains `FundsHeld` until CSV upload.
8. Call adapter with unique biller reference and 10 s timeout:
   - success → `Completed`, capture held (`CAPTURE`), credit agent 40% of fee (`COMMISSION`), audit, enqueue completion notification.
   - refusal → `Failed` then `Refunded`, release full hold, restore daily principal, audit, notify.
   - timeout/malformed → `Unknown`, keep funds held, persist re-query 1/5/15 min, return `202` “Sent / Processing”.
9. Cache result under the idempotency key; notifications are asynchronous and never roll back payment state.

### 4.4 Wallet & Ledger Rules

- `wallets` has **no** mutable balance columns. Available/held balances are derived by summing `ledger_entries` per `bucket` (`docs/design/er-database.puml:244-249`).
- Every balance change writes a `LedgerEntry`; corrections are new reversing entries referencing the original, never updates/deletes.
- Hold writes available-debit + held-credit; release writes held-debit + available-credit; capture finalizes held as spent; commission credits the agent wallet.
- `LedgerEntryType`: `TOP_UP`, `HOLD`, `RELEASE`, `CAPTURE`, `COMMISSION`; `BalanceBucket`: `AVAILABLE`, `HELD`.
- Exact decimals: `0.10 + 0.20 = 0.30`; DB `DECIMAL(19,2)`; application decimal type; `HALF_UP`.
- Atomicity: if any write in a hold/release/capture fails, none persist.

**Issue #28 status:** `LedgerRepository` exposes only `append()` and `sumByBucket()`; PostgreSQL triggers reject direct UPDATE/DELETE on `ledger_entries` and `audit_logs`. Wallet rows contain identity/currency only, and the daily-limit consumption is inferred from immutable payment states rather than a mutable counter.

### 4.5 Fees, Promotions & Commission

| Service | Rule | Example |
|---|---|---|
| Electricity (ElectroCo) | Fixed 2.50 EGP | 100.00 bill → total 102.50 |
| Water (AquaCo) | Fixed 2.50 EGP | 340.00 bill → total 342.50 |
| Mobile top-up (TopUpNet) | 1.5%, minimum 1.00, 2 dp `HALF_UP` | 50.00 → 1.00; 150.50 → 2.26; 1,000.10 → 15.00 |
| Internet (NetCo) | Tiered at 200.00: ≤200.00 → 2.00; >200.00 → 4.00 | 200.00 → 2.00; 200.01 → 4.00 |
| Promotion | 0.00 fee on configured biller, inclusive dates, customer timezone | Commission 0.00 during promo |
| Agent commission | 40% of service fee, 2 dp `HALF_UP`, only on `Completed` | Fee 2.50 → 1.00; fee 2.26 → 0.90 |

- Fee is re-evaluated at **payment time**, not locked from quote time.
- On failure/refund, full principal + fee is returned; no fee is earned.
- Runtime-editable: fees, promotions, payment/top-up limits. **Not** editable: 40% commission, velocity rule, 10 s timeout, retry schedules.

**Issue #27 implementation status (2026-12-15):** fee strategies, 5.00–10,000.00 single-payment range, 7-day quote expiry, inclusive `Africa/Cairo` promotion evaluation (via `Intl` with `TZ=Africa/Cairo` in containers), promotion overlap guard, and payment-time fee-change detection are implemented in `src/modules/billing/` + `src/common/money/money.ts`. `BillingService.evaluateFeeAtPaymentTime()` is a pure evaluation hook only — no payment/wallet/ledger side effects. Admin CRUD/RBAC/audit for fees/promotions is still deferred (see D8 and §4.1).

### 4.6 Fraud & Limits

- **Velocity:** >5 distinct `Initiated` requests in 60 s → 6th rejected and account blocked 10 min; block also rejects top-ups; read-only access and in-flight payments continue; persisted/unblock timer; agent traffic exempt from customer velocity rule; support override audited.
- **Limits:** single-payment 5.00–10,000.00; daily payment principal 5,000 Basic / 30,000 Verified (Cairo day); daily top-up 30,000 Basic / 100,000 Verified; no maximum wallet balance.
- **Consumption/restoration:** principal consumed on `FundsHeld` (including `SentToBiller`/`Unknown`); restored on `Failed → Refunded`, including an `Unknown` later refused. Fees excluded from limits.
- **Agent payments:** customer limits and status apply; agent wallet funds the payment.

**Issue #28 status:** `src/modules/fraud/fraud-check.ts` implements the ordered chain (account status → velocity → single → daily), exact rejection reasons, agent velocity exemption, and Basic/Verified principal limits. `FraudCheckGate` supplies account/wallet/daily usage from PostgreSQL, persists a 10-minute velocity block, and lazily clears expired blocks. A background unblock timer is still deferred.

### 4.7 Background Jobs & Timers (target, restart-safe)

| Job | Schedule | State source | Behavior |
|---|---|---|---|
| Unknown re-query | 1 m, 5 m, 15 m after entering `Unknown` | `requery_schedules` in PG | Status query only, never a new payment; stop on terminal state; max 3 business days held |
| Velocity unblock | 10 min after block | `accounts.blocked_until` | Clear block; in-flight payments unaffected |
| Notification retry | 10 s, 45 s, 2.5 min (4 attempts total) | `notifications` in PG | Mark `DELIVERED`/`UNDELIVERED`; never alter payment state |
| NetCo batch | Daily CSV upload + next-morning result | settlement/result files | Upload → `SentToBiller`; result → `Completed` or `Failed → Refunded` |
| Nightly reconciliation | Nightly per biller | settlement files + ledger | Match, dedupe by file hash, flag discrepancies, write audit |

**Issue #28 status:** `requery_schedules` rows at 1/5/15 minutes are persisted on `UNKNOWN` and cancelled on refund/completion. No worker executes them yet; timers survive restarts as rows, but firing/resolution requires the deferred job layer.

Redis (AOF, `noeviction`) may transport jobs, but the app must rebuild pending work from PostgreSQL after a flush/restart (NFR-8).

### 4.8 Callbacks (TopUpNet only)

- Endpoint: `POST /webhooks/billers/topupnet` with `X-Signature` HMAC-SHA256 over the raw body.
- Invalid/missing signature → `401`, no change, security log.
- Deduplicate by PayLink payment reference. Duplicate → `200 OK`, zero ledger/commission/state changes.
- Unknown reference → `404`.
- Valid success on `Unknown` → `Completed`; valid failure → `Failed → Refunded`; conflicting callback on a final state → `200` + discrepancy record.
- Callbacks never apply to ElectroCo/AquaCo/NetCo; those resolve via re-query/settlement only.

### 4.9 Reconciliation & Audit

- Settlement files from all billers; parse CSV/XML, dedupe by hash, match against ledger, flag mismatches. Discrepancy reasons: `AMOUNT_MISMATCH`, `MISSING_IN_PAYLINK`, `MISSING_IN_FILE`, `DUPLICATE_LINE`, `UNRESOLVED_UNKNOWN`, `CONFLICTING_CALLBACK`.
- Never auto-correct; `Unknown` is refunded only after confirmed non-receipt (`Failed → Refunded`).
- Audit is append-only, written in the same transaction as the money movement/admin action; denied attempts are recorded in their own transaction; retain 5 years; no secrets/PANs.
- Daily totals: strictly `Failed` per biller; columns `Gross Fees`, `Commissions Paid`, `Net Fees`; attributed to Cairo day of final state.

---

## 5. Conventions & Guardrails

### 5.1 Code & Naming

- **NestJS:** one module per bounded context; controllers thin; orchestration/domain logic in services/domain classes; repositories isolate SQL.
- **TypeScript:** `strictNullChecks` + `noImplicitAny` are on; `strict: true` is **not** enabled (`tsconfig.json`). Prefer explicit types on public boundaries; no `any` unless justified.
- **DB naming:** `snake_case` tables/columns, plural table names (`ledger_entries`, `requery_schedules`). TS/DTO: `camelCase`. Enums: DB `UPPER_SNAKE` strings as in ERD; TS PascalCase.
- **Time:** store UTC timestamps; compute Cairo business day in the app (`TZ=Africa/Cairo` in containers, PG stores UTC).
- **API:** validate DTOs with `class-validator` + global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`); return explicit domain errors/reasons; never leak secrets or raw card data.
- **Money:** dedicated `Money`/decimal value object; accept no JS `number` for monetary fields; 2 dp `HALF_UP`; currency fixed `EGP`.
- **Errors/state:** illegal state transitions must be rejected and logged; do not silently coerce.

### 5.2 Testing Requirements

- Jest config: `rootDir: src`, `testRegex: .*\.spec\.ts$`; colocate `*.spec.ts` next to code (`package.json:35-52`).
- NFR-6: >=70% line coverage on domain logic; one automated test per hard case; TDD evidence for >=3 features.
- **8 hard cases that must exist:** duplicate payment request; 12 s biller response → `Unknown`; AquaCo refusal → `Failed` + refund + SMS; two concurrent payments with one affordable; SMS provider down at completion; duplicate TopUpNet callback; settlement file disagreeing with a `Failed` payment; adding a biller without touching other modules.
- Add integration/contract tests for: HMAC valid/invalid/replayed callbacks; RBAC; restart mid-timer; ledger update/delete rejection; decimal arithmetic; reconciliation mismatch.
- Current local suite: 21 suites / 101 tests. `collectCoverageFrom` now includes runtime TypeScript modules (excluding specs, `main.ts`, migrations); domain coverage is high (state 100% lines, fraud 98%, orchestration 94%, idempotency 97%). CI still runs only lint/build/unit/compose smoke; do not claim full NFR/CI coverage until the hard cases and threshold are added to CI.

### 5.3 Configuration & Secrets

- Copy `.env.example` → `.env`; `CHANGE_ME` values are placeholders and must be replaced. Never commit `.env`.
- Required secrets: `DB_PASSWORD`, `JWT_SECRET`, `BILLER_CALLBACK_HMAC_SECRET`; biller/provider URLs and keys; `BACKUP_DIR`.
- Compose injects `TZ`, `DB_HOST`, `DB_PORT`, `REDIS_HOST`, `REDIS_PORT` (`docker-compose.yaml:11-16`). App reads `PORT`.
- Startup fails fast on missing/placeholder secrets via `ConfigModule` + Joi (`src/config/env.validation.ts`); secret values are never logged.
- Runtime config lives in `system_configurations` and is admin-editable; core rules remain static.

### 5.4 Git / CI Discipline

- Keep commits scoped; CI gate is `npm ci → lint → build → test --coverage` + production image build + `docker compose config` + stack smoke + `/health` (`.github/workflows/ci.yml`).
- CD is parked (`workflow_dispatch` only) until Phase 2 credentials/environments exist (`.github/workflows/cd.yml:6-9`). Do not assume automatic deploys.
- Dependabot updates npm, Docker, Compose, and Actions weekly. Review base-image bumps (tzdata affects Egypt DST).

---

## 6. Build, Run, Test, Deploy

### 6.1 Local (Node)

```bash
npm ci
npm run lint
npm run build
npm test                 # Jest (21 suites / 101 tests after Issue #28 Phase C)
npm run test:cov         # coverage -> ./coverage
cp .env.example .env     # set DB_PASSWORD/JWT_SECRET/BILLER_CALLBACK_HMAC_SECRET
npm run migration:run    # builds, then TypeORM CLI applies compiled migrations
npm run start:dev        # Nest watch, PORT default 3000
npm run start:prod       # node dist/main.js (after build)
```

Startup fails fast if a required secret is missing or still `CHANGE_ME` (`src/config/env.validation.ts`). Health check: `GET http://localhost:3000/health` → `{"status":"ok","uptime":...}`. Issue #27 endpoints: `GET /billers`, `POST /quotes` (`billerCode`, `subscriberIdentifier`, optional `serviceCode`, `requestedAmount`, `customerId` — `customerId` is a TODO(auth) workaround). Issue #28 endpoint: `POST /payments` with JSON `{ quoteId, optional payerId }` and required `Idempotency-Key` header (body `idempotencyKey` is a compatibility fallback); payer/customer remain `TODO(auth)` placeholders.

### 6.2 Docker Compose (recommended clean-clone path)

```bash
cp .env.example .env     # set DB_PASSWORD and other secrets
docker compose up -d --build --wait
curl http://localhost:3000/health
docker compose down -v   # stop + remove volumes
```

Services: `api` (dev target, bind-mounted source, inspector `127.0.0.1:9229`), `migrate` (profile `migrate`, one-shot), `postgres` 16.16, `redis` 7.4. Optional pgAdmin: `docker compose -f docker-compose.yaml -f docker-compose.tools.yaml up -d pgadmin`.

Migrations: `docker compose run --rm migrate` runs `migration:run:prod` (compiled data source; creates 13 tables + seed billers/placeholder account/wallet).

### 6.3 Production / Server

- Image stages: `dev`, `build`, `production` (non-root `node`, `tini` PID 1, healthcheck). Production limits: 1 CPU / 512 MB; Node heap 384 MB; `stop_grace_period: 30s`.
- Compose overrides: `docker-compose.prod.yaml` (prod target, no debug port, restart, backup sidecar) + `docker-compose.deploy.yaml` (pull prebuilt image by digest).
- `deploy.sh` (on server): pull → start PG/Redis/backup → pre-migration `pg_dump` → run migrations → start API → record `.candidate_image`. `./deploy.sh confirm` marks known-good; `./deploy.sh rollback` swaps to last known-good image. **Schema is not rolled back** — migrations must be expand/contract and backward compatible.
- Rollback state files: `.candidate_image`, `.good_image` (gitignored); lock: `.deploy.lock`; dumps: `${BACKUP_DIR}/pre-migrate/*.dump`.

### 6.4 CI/CD Commands (reference)

- CI: `.github/workflows/ci.yml` (active on every push/PR).
- CD: `.github/workflows/cd.yml` (manual only; builds once on `main`, Trivy HIGH/CRITICAL gate, digest deploy, staging/prod environments, smoke test, confirm/rollback).

---

## 7. Fragile Areas & Do-Not-Touch Rules

**Never change without explicit design approval + tests + `AGENT.md` update:**

1. **State machine** (`docs/design/state-payment.puml`, `src` future implementation): only the transitions in §4.2. `Completed`/`Rejected`/`Refunded` are terminal. No `Unknown → Refunded`.
2. **Ledger/audit immutability:** never add `UPDATE`/`DELETE` paths for `ledger_entries` or `audit_logs`; never add mutable wallet balance columns. Corrections are reversing entries.
3. **Money arithmetic:** never use floating point; never change `HALF_UP`/2 dp/EGP without a requirements change.
4. **Idempotency:** never bypass the composite key check; never create a second payment/hold/ledger entry for a replay; preserve 24 h TTL and `409` semantics.
5. **Fixed core rules:** 40% commission, 10 s timeout, velocity >5/60 s → 10 min, re-query 1/5/15 m, notification 4 attempts. These are **not** admin-editable.
6. **`Unknown` safety:** keep funds held; do not auto-refund; require confirmed non-receipt from biller/callback/settlement.
7. **Biller isolation:** new/changed biller logic belongs only in the biller integration module + config. Do not leak protocol details into domain/services.
8. **Cairo business day:** limits/promotions/daily totals use `Africa/Cairo`; keep `tzdata` current.
9. **Deploy/rollback:** `deploy.sh` must dump before migrations; migrations must be backward compatible; do not remove `!override`/`!reset` semantics in Compose overrides.
10. **Security:** never expose inspector port publicly (only `127.0.0.1:9229`); never log secrets/PANs; never commit `.env`; keep Redis `noeviction`.
11. **CI/CD workflows:** CD is intentionally parked; enabling auto-deploy requires environments/secrets and an `AGENT.md` update.
12. **Duplicated diagrams:** `docs/design/` is canonical; `stitch/stitch/` copies may drift. Do not silently edit one copy.

**Fragile implementation details:**
- PostgreSQL stores UTC while app computes Cairo days (`docker-compose.yaml:74`).
- Production API has a 512 MB limit and 384 MB V8 heap; avoid unbounded in-memory queues.
- `tini` handles SIGTERM; in-flight payments get 30 s grace.
- Compose interpolation requires `.env` before **any** command, including `config`/`down` (CI creates it explicitly).
- `migrate` uses the same image as the API and never starts on `up`.

---

## 8. Changelog / Living Architecture Log

Append a new row for every architectural/dependency/API/schema/directory/workflow change. Keep newest first.

| Date (UTC) | Agent / Author | Change | Files |
|---|---|---|---|
| 2026-12-15 | OpenCode (Issue #28 Phases B/C) | Implemented payment persistence and API wiring: additive 8-table migration (wallets, ledger_entries, payments, payment_transitions, idempotency_keys with composite unique, requery_schedules, biller_callbacks, audit_logs), append-only DB triggers/repositories, ledger-derived balances, transaction-scoped TypeORM adapters, `POST /payments`, `BillerAdapter.pay/queryStatus` stubs (NetCo batch-safe), persisted 1/5/15-minute re-query rows, velocity-block persistence and no-op notification port. Updated coverage collection and `AGENT.md`. Active workers, TopUpNet HMAC webhook, notification providers and reconciliation remain deferred. | `src/database/migrations/1710000001000-AddPaymentSchema.ts`, `src/database/data-source.ts`, `src/app.module.ts`, `src/modules/{payments,fraud,ledger,audit,wallets}/`, `src/integrations/billers/`, `package.json`, `AGENT.md` |
| 2026-12-15 | OpenCode (Issue #28 Phase A) | Added pure payment domain: strict immutable state machine, chain-of-responsibility fraud checks, composite-key idempotency decisions, Cairo business date helper, and payment orchestrator with narrow ports + in-memory-fake unit tests. No schema/HTTP/worker/callback/notification wiring yet. Cleaned stale `AGENT.md` notes (validation/Joi status, 17-entity ERD count) and recorded Phase A status. | `src/common/time/`, `src/modules/fraud/`, `src/modules/payments/`, `src/modules/billing/promotions/promotion.ts`, `AGENT.md` |
| 2026-12-15 | OpenCode (Issue #27) | Implemented FR-7/FR-8/FR-16 billing slice: `Money` value object, fee strategies, Cairo promotions, 7-day quotes, biller catalog, stub `BillerAdapter`s, `GET /billers` + `POST /quotes`. Added TypeORM/`pg`/`@nestjs/config`/Joi/validation deps, real schema migration (`accounts` minimal + billing tables), fail-fast secret validation, global `ValidationPipe`, and updated migration scripts. Auth/RBAC/audit, payment orchestration, Redis/queues, and mock-biller Compose services remain deferred. | `src/common/money/`, `src/config/`, `src/database/`, `src/integrations/billers/`, `src/modules/{accounts,billing}/`, `src/app.module.ts`, `src/main.ts`, `package.json`, `package-lock.json`, `.env.example`, `docker-compose.yaml`, `AGENT.md` |
| 2026-12-11 | OpenCode (initial analysis) | Created `AGENT.md`; documented target architecture from 9 PlantUML diagrams + requirements, mapped current NestJS skeleton, recorded 12 diagram↔code discrepancies, invariants, workflows, conventions, and guardrails. No application source modified. | `AGENT.md` |
