# AGENT.md â€” PayLink Architectural Source of Truth

> ## âš ï¸ AGENT MAINTENANCE RULE (MANDATORY â€” READ BEFORE ANY TASK)
>
> **Before finishing any task that modifies system architecture, adds/removes dependencies, alters APIs or database schemas, changes directory structure, or updates core workflows, you MUST update `AGENT.md` to reflect those changes and append a brief entry to the [Changelog](#8-changelog--living-architecture-log).**
>
> This applies to **you and every future agent**. Do not leave `AGENT.md` out of sync with the codebase. If a change makes a statement in this file false, fix it in the same task. Architectural change without an `AGENT.md` update is an incomplete task.

**Repository state as of 2026-12-11:** Phase 1 design + DevOps skeleton. The diagrams and requirements describe the **target** PayLink system; the runtime code currently implements only `GET /` and `GET /health`. Treat all unimplemented behavior below as **specification, not shipped functionality**. See [Â§2.6 Discrepancies](#26-diagram--code-discrepancies-must-reconcile).

**Source-of-truth precedence:** `docs/requirements.md` (business rules / acceptance criteria) â†’ `docs/design/*.puml` (target structure) â†’ `src/` (what actually runs today). When claims conflict, follow the higher source for intent, describe actual behavior from `src/`, and log the conflict in Â§2.6.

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

**Core non-negotiable rules (fixed, not runtime-editable):** 40% agent commission on `Completed`, 10-second biller timeout, velocity >5 distinct `Initiated` requests / 60 s â†’ 10-minute block, re-query at 1/5/15 min, notification 1 initial + 3 retries, immutable ledger/audit, `Unknown` never auto-refunded.

### 1.2 Tech Stack

| Layer | Technology | Evidence |
|---|---|---|
| Runtime | Node.js >=22, TypeScript 5.6 | `package.json:53-55`, `tsconfig.json` |
| Framework | NestJS 10 (`@nestjs/common`, `core`, `platform-express`) | `package.json:17-23` |
| Persistence (target) | PostgreSQL 16 (source of truth) | `docker-compose.yaml:67-84`, `docs/design/er-database.puml` |
| Queue layer (target) | Redis 7 (AOF, `noeviction`; **not** source of truth) | `docker-compose.yaml:86-100`, `.env.example:18-21` |
| Container | Docker + Compose >=2.24, multi-stage Node 22.23.5 Alpine | `Dockerfile`, `docker-compose*.yaml` |
| Tests | Jest 30 + ts-jest | `package.json:35-52` |
| Lint | ESLint 8 + `@typescript-eslint` | `.eslintrc.js` |
| CI/CD | GitHub Actions (CI active; CD parked) | `.github/workflows/ci.yml`, `.github/workflows/cd.yml` |

**Money:** EGP only, `DECIMAL(19,2)` / decimal value object, rounding `HALF_UP`, **never floating point** (`docs/requirements.md` NFR-9; `docs/design/domain-class.puml:445-448`).

### 1.3 Current Implementation Reality

| Area | State | Evidence |
|---|---|---|
| HTTP API | Only `GET /` (greeting) and `GET /health` (`{status:"ok",uptime}`) | `src/app.controller.ts:8-16`, `src/app.service.ts:9-16` |
| Bootstrap | Nest app listens on `PORT` (default 3000) at `0.0.0.0` | `src/main.ts:5-9` |
| Modules | Root module only; no feature imports | `src/app.module.ts:5-10` |
| Database | **No** DB client, ORM, schema, or migrations | `package.json:14-15`; no `src/**/entities` |
| Redis/queues | **No** Redis client or queue code; Redis only in Compose | `docker-compose.yaml:86-100` |
| Biller adapters | **None** | no `src/integrations` |
| Auth/RBAC/HMAC | **None**; secrets exist only in env template | `.env.example:23-25` |
| Test suite | 2 Jest assertions on the skeleton | `src/app.controller.spec.ts` |
| Mock billers | Present as local `mock-*` services (NFR-11 / FR-15) | `docker-compose.yaml`, `docker-compose.prod.yaml`, `docker/mocks/billers/server.js` |
| Local state | `node_modules`, `dist`, `.env` absent | workspace check |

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
| ER database | `docs/design/er-database.puml` | 20-table relational schema + invariants (17 core + 3 auth tables) |
| Pay-bill sequence | `docs/design/sequence-pay-bill.puml` | Happy path, idempotency, hold, biller outcomes |
| Refund sequence | `docs/design/sequence-refund.puml` | `Failed â†’ Refunded` atomic release + notifications |
| Payment state machine | `docs/design/state-payment.puml` | 8 states, legal transitions, final states |
| Use cases | `docs/design/use-case.puml` | Actors, UC packages, include/extend |

### 2.2 Architectural Styles (synthesized)

1. **Web Services / edge** â€” stateless REST for mobile/agent, webhook ingress, outbound HTTP clients. Target routes: `/payments`, `/quotes`, `/wallets`, `/topups`, `/admin/*`, `/support/*`, `POST /webhooks/billers/topupnet`.
2. **Pipe-and-Filter** â€” fail-fast pre-payment verification; webhook verification; nightly settlement reconciliation.
3. **Layered (N-tier)** â€” Controller â†’ Domain/Orchestration â†’ Repository, with ACID + row-level locking and ledger-derived balances.
4. **Event-Based / Plug-in** â€” `BillerAdapter` contract behind a factory/facade; one adapter per biller; 10 s timeout isolation.
5. **Messaging** â€” durable queues/timers for re-query, velocity unblock, notification retries; state persisted in PostgreSQL so Redis can be flushed/rebuilt.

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
| 1 | Client payment | Client â†’ REST â†’ pre-payment filters â†’ controller â†’ orchestrator â†’ repositories â†’ PostgreSQL | Idempotency check first; auth/RBAC; decimal + limits; audit + hold in one TX |
| 2 | Biller execution | Orchestrator â†’ biller facade â†’ adapter â†’ outbound HTTP â†’ biller | Per-biller isolation; 10 s timeout on live billers; unique biller reference |
| 3 | Webhook callback | TopUpNet â†’ webhook edge â†’ verify HMAC + dedup â†’ domain state transition | Invalid sig `401`; duplicate `200` no-op; unknown ref `404`; callbacks TopUpNet-only |
| 4 | Async timers | Domain â†’ durable queue â†’ re-query / velocity / notification workers â†’ persistence/provider | Persisted due times survive restart; exactly-once intent; Redis flush recoverable from PG |
| 5 | Reconciliation | Settlement file source â†’ nightly pipeline â†’ match ledger â†’ discrepancy/audit writes | All billers; dedupe file hashes; never auto-refund `Unknown` without confirmed non-receipt |
| 6 | Admin/support | REST â†’ RBAC â†’ repositories | Runtime fee/limit edits audited; support read-only history + block/unblock with reason |

### 2.5 Service Boundaries & Invariants

- **Biller isolation boundary (NFR-4):** adding/changing a biller may touch only the biller integration module + configuration. No changes in accounts, wallet, payment orchestration, fraud, ledger, or notification modules.
- **PostgreSQL is the source of truth.** Ledger, audit, idempotency, timers/schedules, notifications, runtime config live in PG. Redis is a transport/queue convenience; after a flush the app must rebuild work from PG (`docker-compose.yaml:89-92`).
- **Transaction boundary:** ledger entry + daily-limit consumption + audit record commit atomically. If audit write fails, money does not move (`docs/requirements.md` FR-25).
- **Ledger invariant:** `wallets` has no mutable balance columns; `available`/`held` = `SUM(ledger_entries.amount)` grouped by bucket (`docs/design/er-database.puml:244-249`).
- **Final states:** `Completed`, `Rejected`, `Refunded` are immutable. `Failed` is transient (pre-refund), not final.
- **Unknown:** funds stay held; customer sees â€œSent / Processingâ€; no direct `Unknown â†’ Refunded` edge; resolution only via re-query/callback/settlement evidence.

### 2.6 Diagram â†” Code Discrepancies (MUST reconcile)

| # | Discrepancy | Evidence | Agent guidance |
|---|---|---|---|
| D1 | Diagrams describe full domain; code is an empty Nest skeleton | `docs/design/*.puml` vs `src/app.module.ts:5-10` | Treat diagrams as target spec. Do not assume endpoints/tables exist. |
| D2 | Persistence, config, JWT, validation, decimal and XML dependencies are installed | `package.json` (`@nestjs/config`, `@nestjs/jwt`, `@nestjs/typeorm`, `class-transformer`, `class-validator`, `decimal.js`, `pg`, `fast-xml-parser`) | Keep `package-lock.json`, `node_modules` and imports in sync across both the domain modules and the biller integration module. |
| D3 | Real TypeORM migrations exist; the Compose migration wrapper remains available | `src/database/migrations/`, `scripts/run-migrations.js`, `package.json` | Use `npm run migration:run` for the domain schema; `npm run migration:run:compose` retains the wrapper path. Keep migrations backward compatible (see `deploy.sh:66-68`). |
| D4 | ERD schema is expanded by auth, catalog, promotion and runtime-config tables | `docs/design/er-database.puml`, `src/database/migrations/` | Implemented tables include `accounts`, `wallets`, `ledger_entries`, `audit_logs`, `otp_challenges`, `auth_credentials`, `refresh_tokens`, `idempotency_keys`, `billers`, `biller_services`, `biller_input_fields`, `promotions` and `system_configurations`. Preserve append-only ledger/audit constraints. |
| D5 | NFR-11 requires Compose to start mock billers; the local stack defines `mock-electroco`, `mock-aquaco`, `mock-topupnet`, and `mock-netco` | `docs/requirements.md` NFR-11, `docker-compose.yaml`, `docker-compose.prod.yaml`, `docker/mocks/billers/server.js` | Resolved: keep biller-named Compose services confined to `mock-*`; production integration code must not become a Compose service. |
| D6 | Biller protocol conflict: use-case says AquaCo **SOAP/XML**, ElectroCo **REST/JSON**; architecture docs say AquaCo **REST/JSON** and ElectroCo **v2 signed/piasters** | `docs/design/use-case.puml:99-102` vs `docs/design/Architectural Styles & Module Responsibilities.puml:49-50`, `docs/design/Architecture Diagram.puml:23,69-70,83-84` | Requirements/stakeholders (Â§2, `docs/requirements.md`) are authoritative: AquaCo SOAP/XML, ElectroCo v2 signed REST/piasters, TopUpNet async REST, NetCo CSV. Correct diagrams when implementing. |
| D7 | Startup secret validation is documented but absent | `.env.example:8` (â€œMUST refuse to startâ€ on `CHANGE_ME`), `src/main.ts` does not validate | Add a config module that fails fast; do not log secret values. |
| D8 | JWT/HMAC secrets exist in env but no auth/RBAC/HMAC implementation | `.env.example:23-25`; `src/` has none | Implement guards, role decorators, and signature verification before exposing protected routes. |
| D9 | CI does not test the 8 hard cases, coverage threshold, load, or reconciliation | `.github/workflows/ci.yml:43-90` (lint/build/unit/compose smoke only); Trivy runs only in parked CD | Add the required tests to CI when code exists; update this row. |
| D10 | Local Node is v24; container/engine target Node 22 | workspace `node --version` vs `Dockerfile:10`, `package.json:53-55` | Use Node 22 for parity or update both deliberately. |
| D11 | `docs/design` and `stitch/stitch` contain duplicate diagram copies; an extra `Architecture Diagram.puml` exists only in repo docs | file listing | Treat `docs/design/` as canonical; avoid editing both copies silently. |
| D12 | Use-case diagram labels TopUpNet as a live biller and a callback actor; NetCo batch optional | `docs/design/use-case.puml:86-103` | Preserve distinction: TopUpNet is the only callback source; NetCo is batch-only. |

---

## 3. Directory & Module Map

### 3.1 Current Tree (actual)

```text
.
â”œâ”€â”€ src/                              # ONLY runtime code (skeleton)
â”‚   â”œâ”€â”€ main.ts                       # bootstrap; PORT env; listens 0.0.0.0
â”‚   â”œâ”€â”€ app.module.ts                 # root module; empty imports
â”‚   â”œâ”€â”€ app.controller.ts             # GET / and GET /health
â”‚   â”œâ”€â”€ app.service.ts                # greeting + HealthResponse
â”‚   â””â”€â”€ app.controller.spec.ts        # 2 Jest smoke assertions
â”œâ”€â”€ docs/
â”‚   â”œâ”€â”€ requirements.md               # canonical 28 FRs (FR-27 deferred), 12 NFRs, decisions
â”‚   â”œâ”€â”€ design/*.puml                 # 9 PlantUML sources (see Â§2.1)
â”‚   â”œâ”€â”€ Report.md / Report.pdf        # final report pack
â”‚   â””â”€â”€ prompt-log.md                 # AI prompt/decision log
â”œâ”€â”€ .github/workflows/ci.yml          # active gate: lint/build/test/docker/compose smoke
â”œâ”€â”€ .github/workflows/cd.yml          # parked (workflow_dispatch) build/scan/push/deploy/rollback
â”œâ”€â”€ .github/dependabot.yml            # weekly npm/docker/compose/actions updates
â”œâ”€â”€ Dockerfile                        # stages: base â†’ deps â†’ dev â†’ build â†’ prod-deps â†’ production
â”œâ”€â”€ docker-compose.yaml               # dev: api + migrate profile + postgres + redis
â”œâ”€â”€ docker-compose.prod.yaml          # prod override: prod target, limits, backup sidecar
â”œâ”€â”€ docker-compose.deploy.yaml        # server override: prebuilt image by digest
â”œâ”€â”€ docker-compose.tools.yaml         # dev-only pgAdmin
â”œâ”€â”€ deploy.sh                         # server deploy/confirm/rollback with pre-migration dump
â”œâ”€â”€ docker/mocks/billers/server.js     # local mock ElectroCo/AquaCo/TopUpNet/NetCo API
â”œâ”€â”€ scripts/                          # migration runner + stack smoke test
â”œâ”€â”€ package.json / package-lock.json  # scripts + deps
â”œâ”€â”€ tsconfig.json / tsconfig.build.json / nest-cli.json / .eslintrc.js
â”œâ”€â”€ .env.example                      # required env template (never commit .env)
â”œâ”€â”€ README.md                         # run/CI/rollback summary
â”œâ”€â”€ .dockerignore / .gitignore
â””â”€â”€ AGENT.md                          # this file
```

### 3.2 Target Module Map (not yet implemented)

Use NestJS module-per-bounded-context. Suggested layout (create only when implementing; update this file then):

```text
src/
â”œâ”€â”€ config/                     # env validation, typed config, startup fail-fast
â”œâ”€â”€ common/
â”‚   â”œâ”€â”€ money/                  # Money value object, EGP decimal helpers (HALF_UP)
â”‚   â”œâ”€â”€ errors/                 # domain/API error taxonomy
â”‚   â””â”€â”€ decorators/guards/      # RBAC, current-actor
â”œâ”€â”€ modules/
â”‚   â”œâ”€â”€ accounts/               # registration, verification, block/unblock, RBAC
â”‚   â”œâ”€â”€ auth/                   # OTP registration, scrypt login, JWT access/refresh, guards
â”‚   â”œâ”€â”€ wallets/                # ledger-derived balances, paginated history, card/agent-cash top-ups
â”‚   â”œâ”€â”€ ledger/                 # append-only entries, balance queries, ledger-owned money audit
â”‚   â”œâ”€â”€ idempotency/            # scoped (actorId, endpoint, key) 24h store, cached-4xx replay
â”‚   â”œâ”€â”€ billing/                # billers, services, input fields, promotions, quotes
â”‚   â”œâ”€â”€ payments/               # orchestrator, state machine
â”‚   â”œâ”€â”€ fraud/                  # account/velocity/single/daily chain
â”‚   â”œâ”€â”€ notifications/          # SMS/push/in-terminal + retry worker
â”‚   â”œâ”€â”€ reconciliation/         # settlement ingest, discrepancy report
â”‚   â”œâ”€â”€ audit/                  # append-only audit writes/search (ascending by default)
â”‚   â”œâ”€â”€ admin/                  # runtime config, daily totals
â”‚   â””â”€â”€ support/                # payment search/history, account actions
â”œâ”€â”€ integrations/billers/
â”‚   â”œâ”€â”€ biller-adapter.interface.ts
â”‚   â”œâ”€â”€ biller-adapter.factory.ts
â”‚   â”œâ”€â”€ electroco/ aquaco/ topupnet/ netco/
â””â”€â”€ jobs/                       # re-query, velocity unblock, notification, NetCo, recon
```

**Module responsibilities (from diagrams):**

| Module | Responsibility | Key invariants |
|---|---|---|
| Accounts & Wallet | Customer/Agent/Admin/Support/Finance/Auditor; wallet views; top-ups | Customer limits apply even for agent payments; agent wallet is the funding source |
| Biller Catalog | Billers, services, input-field definitions, quotes, promotions | Disabled billers hidden/rejected; in-flight payments continue |
| Payments | Inquiry â†’ quote â†’ pay; strict state machine; idempotency; requery schedules | No illegal transitions; final states immutable; duplicate requests never double-charge |
| Fees & Fraud | Strategy-based fees; chain-of-responsibility checks | `HALF_UP` 2 dp; single-payment check before daily limit; principal excludes fees |
| Biller Integration | One adapter per protocol; factory creation; timeout isolation | Adding/changing a biller touches only this boundary + config |
| Notifications | SMS/push/in-terminal; persisted retries | Provider outage never changes payment state |
| Reconciliation | Nightly per-biller settlement match; discrepancy report | Never auto-fix; `Unknown` refund only with confirmed non-receipt |
| Audit | Append-only money/admin audit | Same TX as movement; denied attempts separate TX; 5-year retention |

---

## 4. Core Workflows & State Management

### 4.1 Authentication & Authorization (target)

- **Roles:** `CUSTOMER`, `AGENT`, `ADMIN`, `SUPPORT`, `FINANCE_ANALYST`, `AUDITOR` (`docs/design/domain-class.puml:88-95`).
- **JWT** via separate `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (with `token_version` revocation on `auth_credentials`); role guards on `/admin/*`, `/support/*`, `/accounts/:id/verification`, `/audit-logs`, and wallet/top-up routes. Customer A must never read Customer B's wallet/history (FR-3).
- **Webhook auth:** HMAC-SHA256 `X-Signature` using `BILLER_CALLBACK_HMAC_SECRET`; missing/invalid â†’ `401`, no state change (NFR-7, FR-14).
- **Secrets:** `.env` only, never committed. App fails fast on empty/`CHANGE_ME` secrets (`src/config/env.validation.ts`). Never log secrets or card PANs.
- **Idempotency scope:** `(actorId, endpoint, key)`, TTL 24 h; same payload replays original result (including cached 4xx rejections; only 5xx/timeouts release the key); different payload or in-flight duplicate â†’ `409 Conflict`; missing key â†’ `400 IDEMPOTENCY_KEY_REQUIRED` (FR-10, FR-4).

### 4.2 Payment State Machine (authoritative)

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

**Illegal:** any transition out of `Completed`/`Rejected`/`Refunded`; `Initiated â†’ SentToBiller` (must hold first); `Unknown â†’ Refunded`; `FundsHeld â†’ Completed/Failed` (must be sent for live billers). Log rejected transition attempts.

### 4.3 Pay-a-Bill End-to-End (target)

1. Client sends `POST /payments` with `quoteId`, `idempotencyKey`, payer/customer IDs.
2. **Idempotency gate:** replay cached response (`200`/rejected) or `409` on payload mismatch/in-flight.
3. Re-evaluate fee at payment time (promotions inclusive in `Africa/Cairo`); expired quote (>7 days) or changed total â†’ require new inquiry/re-confirmation, no payment created.
4. Create `Payment` in `Initiated` with principal + fee + total.
5. **Fraud chain:** account status â†’ velocity â†’ single-payment limit (5.00â€“10,000.00) â†’ daily limit (Basic 5,000 / Verified 30,000 principal, Cairo day). Single-payment check precedes daily.
6. **Hold (atomic TX):** lock wallet, verify `available >= total` (no negative balance under concurrency), write immutable `HOLD` entries (available â†’ held), consume principal against daily limit, write audit, transition `Initiated â†’ FundsHeld`.
7. Transition `FundsHeld â†’ SentToBiller`; NetCo remains `FundsHeld` until CSV upload.
8. Call adapter with unique biller reference and 10 s timeout:
   - success â†’ `Completed`, capture held (`CAPTURE`), credit agent 40% of fee (`COMMISSION`), audit, enqueue completion notification.
   - refusal â†’ `Failed` then `Refunded`, release full hold, restore daily principal, audit, notify.
   - timeout/malformed â†’ `Unknown`, keep funds held, persist re-query 1/5/15 min, return `202` â€œSent / Processingâ€.
9. Cache result under the idempotency key; notifications are asynchronous and never roll back payment state.

### 4.4 Wallet & Ledger Rules

- `wallets` has **no** mutable balance columns. Available/held balances are derived by summing `ledger_entries` per `bucket` (`docs/design/er-database.puml:244-249`).
- Every balance change writes a `LedgerEntry` with `ledger_entries.idempotency_key` (unique `(idempotency_key, wallet_id, bucket)`). `LedgerService` owns the mandatory money audit row per posted wallet in the same `SERIALIZABLE` transaction (`audit_logs.reference_code` indexed `(reference_code, created_at)` and `audit_logs.trigger_source`). Corrections are new reversing entries referencing the original (`reversal_of_entry_id` backlogged to the refund/payments issue), never updates/deletes.
- Wallet history (`GET /wallets/me/history`) is newest-first (`created_at DESC, id DESC`); auditor search (`GET /audit-logs`) is chronological ascending (`created_at ASC, id ASC`) by default with optional `order=desc`.
- Hold writes available-debit + held-credit; release writes held-debit + available-credit; capture finalizes held as spent; commission credits the agent wallet.
- `LedgerEntryType`: `TOP_UP`, `HOLD`, `RELEASE`, `CAPTURE`, `COMMISSION`; `BalanceBucket`: `AVAILABLE`, `HELD`.
- Exact decimals: `0.10 + 0.20 = 0.30`; DB `DECIMAL(19,2)`; application decimal type; `HALF_UP`.
- Atomicity: if any write in a hold/release/capture fails, none persist.

### 4.5 Fees, Promotions & Commission

| Service | Rule | Example |
|---|---|---|
| Electricity (ElectroCo) | Fixed 2.50 EGP | 100.00 bill â†’ total 102.50 |
| Water (AquaCo) | Fixed 2.50 EGP | 340.00 bill â†’ total 342.50 |
| Mobile top-up (TopUpNet) | 1.5%, minimum 1.00, 2 dp `HALF_UP` | 50.00 â†’ 1.00; 150.50 â†’ 2.26; 1,000.10 â†’ 15.00 |
| Internet (NetCo) | Tiered at 200.00: â‰¤200.00 â†’ 2.00; >200.00 â†’ 4.00 | 200.00 â†’ 2.00; 200.01 â†’ 4.00 |
| Promotion | 0.00 fee on configured biller, inclusive dates, customer timezone | Commission 0.00 during promo |
| Agent commission | 40% of service fee, 2 dp `HALF_UP`, only on `Completed` | Fee 2.50 â†’ 1.00; fee 2.26 â†’ 0.90 |

- Fee is re-evaluated at **payment time**, not locked from quote time.
- On failure/refund, full principal + fee is returned; no fee is earned.
- Runtime-editable: fees, promotions, payment/top-up limits. **Not** editable: 40% commission, velocity rule, 10 s timeout, retry schedules.

### 4.6 Fraud & Limits

- **Velocity:** >5 distinct `Initiated` requests in 60 s â†’ 6th rejected and account blocked 10 min; block also rejects top-ups; read-only access and in-flight payments continue; persisted/unblock timer; agent traffic exempt from customer velocity rule; support override audited.
- **Limits:** single-payment 5.00â€“10,000.00; daily payment principal 5,000 Basic / 30,000 Verified (Cairo day); daily top-up 30,000 Basic / 100,000 Verified; no maximum wallet balance.
- **Consumption/restoration:** principal consumed on `FundsHeld` (including `SentToBiller`/`Unknown`); restored on `Failed â†’ Refunded`, including an `Unknown` later refused. Fees excluded from limits.
- **Agent payments:** customer limits and status apply; agent wallet funds the payment.

### 4.7 Background Jobs & Timers (target, restart-safe)

| Job | Schedule | State source | Behavior |
|---|---|---|---|
| Unknown re-query | 1 m, 5 m, 15 m after entering `Unknown` | `requery_schedules` in PG | Status query only, never a new payment; stop on terminal state; max 3 business days held |
| Velocity unblock | 10 min after block | `accounts.blocked_until` | Clear block; in-flight payments unaffected |
| Notification retry | 10 s, 45 s, 2.5 min (4 attempts total) | `notifications` in PG | Mark `DELIVERED`/`UNDELIVERED`; never alter payment state |
| NetCo batch | Daily CSV upload + next-morning result | settlement/result files | Upload â†’ `SentToBiller`; result â†’ `Completed` or `Failed â†’ Refunded` |
| Nightly reconciliation | Nightly per biller | settlement files + ledger | Match, dedupe by file hash, flag discrepancies, write audit |

Redis (AOF, `noeviction`) may transport jobs, but the app must rebuild pending work from PostgreSQL after a flush/restart (NFR-8).

### 4.8 Callbacks (TopUpNet only)

- Endpoint: `POST /webhooks/billers/topupnet` with `X-Signature` HMAC-SHA256 over the raw body.
- Invalid/missing signature â†’ `401`, no change, security log.
- Deduplicate by PayLink payment reference. Duplicate â†’ `200 OK`, zero ledger/commission/state changes.
- Unknown reference â†’ `404`.
- Valid success on `Unknown` â†’ `Completed`; valid failure â†’ `Failed â†’ Refunded`; conflicting callback on a final state â†’ `200` + discrepancy record.
- Callbacks never apply to ElectroCo/AquaCo/NetCo; those resolve via re-query/settlement only.

### 4.9 Reconciliation & Audit

- Settlement files from all billers; parse CSV/XML, dedupe by hash, match against ledger, flag mismatches. Discrepancy reasons: `AMOUNT_MISMATCH`, `MISSING_IN_PAYLINK`, `MISSING_IN_FILE`, `DUPLICATE_LINE`, `UNRESOLVED_UNKNOWN`, `CONFLICTING_CALLBACK`.
- Never auto-correct; `Unknown` is refunded only after confirmed non-receipt (`Failed â†’ Refunded`).
- Audit is append-only, written in the same transaction as the money movement/admin action; denied attempts are recorded in their own transaction; retain 5 years; no secrets/PANs.
- Daily totals: strictly `Failed` per biller; columns `Gross Fees`, `Commissions Paid`, `Net Fees`; attributed to Cairo day of final state.

---

## 5. Conventions & Guardrails

### 5.1 Code & Naming

- **NestJS:** one module per bounded context; controllers thin; orchestration/domain logic in services/domain classes; repositories isolate SQL.
- **TypeScript:** `strictNullChecks` + `noImplicitAny` are on; `strict: true` is **not** enabled (`tsconfig.json`). Prefer explicit types on public boundaries; no `any` unless justified.
- **DB naming:** `snake_case` tables/columns, plural table names (`ledger_entries`, `requery_schedules`). TS/DTO: `camelCase`. Enums: DB `UPPER_SNAKE` strings as in ERD; TS PascalCase.
- **Time:** store UTC timestamps; compute Cairo business day in the app (`TZ=Africa/Cairo` in containers, PG stores UTC).
- **API:** validate DTOs (validation library not yet installed); return explicit domain errors/reasons; never leak secrets or raw card data.
- **Money:** dedicated `Money`/decimal value object; accept no JS `number` for monetary fields; 2 dp `HALF_UP`; currency fixed `EGP`.
- **Errors/state:** illegal state transitions must be rejected and logged; do not silently coerce.

### 5.2 Testing Requirements

- Jest config: `jest.config.js` (`roots: ['<rootDir>/test/unit']`, `testMatch: ['**/*.spec.ts']`, `@app/*` mapped to `src/*`); unit specs live under `test/unit/`. Integration and e2e suites remain deferred with the Docker/CI issue.
- NFR-6: >=70% line coverage on domain logic; one automated test per hard case; TDD evidence for >=3 features.
- **8 hard cases that must exist:** duplicate payment request; 12 s biller response â†’ `Unknown`; AquaCo refusal â†’ `Failed` + refund + SMS; two concurrent payments with one affordable; SMS provider down at completion; duplicate TopUpNet callback; settlement file disagreeing with a `Failed` payment; adding a biller without touching other modules.
- Add integration/contract tests for: HMAC valid/invalid/replayed callbacks; RBAC; restart mid-timer; ledger update/delete rejection; decimal arithmetic; reconciliation mismatch.
- CI currently runs only lint/build/unit/compose smoke (`.github/workflows/ci.yml`); do not claim NFR coverage until tests are added.

### 5.3 Configuration & Secrets

- Copy `.env.example` â†’ `.env`; `CHANGE_ME` values are placeholders and must be replaced. Never commit `.env`.
- Required secrets: `DB_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `BILLER_CALLBACK_HMAC_SECRET`; biller/provider URLs and keys; `BACKUP_DIR`.
- Compose injects `TZ`, `DB_HOST`, `DB_PORT`, `REDIS_HOST`, `REDIS_PORT` (`docker-compose.yaml:11-16`). `main.ts` reads `config.port` from `API_PORT` (default 3000).
- Startup fails fast on missing/placeholder secrets (`src/config/env.validation.ts`).
- Runtime config lives in `system_configurations` and is admin-editable; core rules remain static.

### 5.4 Git / CI Discipline

- Keep commits scoped; CI gate is `npm ci â†’ lint â†’ build â†’ test --coverage` + production image build + `docker compose config` + stack smoke + `/health` (`.github/workflows/ci.yml`).
- CD is parked (`workflow_dispatch` only) until Phase 2 credentials/environments exist (`.github/workflows/cd.yml:6-9`). Do not assume automatic deploys.
- Dependabot updates npm, Docker, Compose, and Actions weekly. Review base-image bumps (tzdata affects Egypt DST).

---

## 6. Build, Run, Test, Deploy

### 6.1 Local (Node)

```bash
npm ci
npm run lint
npm run build
npm test                 # Jest
npm run test:cov         # coverage -> ./coverage
npm run start:dev        # Nest watch, PORT default 3000
npm run start:prod       # node dist/main.js (after build)
```

Health check: `GET http://localhost:3000/health` â†’ `{"status":"ok","uptime":...}`.

### 6.2 Docker Compose (recommended clean-clone path)

```bash
cp .env.example .env     # set DB_PASSWORD and other secrets
docker compose up -d --build --wait
curl http://localhost:3000/health
docker compose down -v   # stop + remove volumes
```

Services: `api` (dev target, bind-mounted source, inspector `127.0.0.1:9229`), `migrate` (profile `migrate`, one-shot), `postgres` 16.16, `redis` 7.4. Optional pgAdmin: `docker compose -f docker-compose.yaml -f docker-compose.tools.yaml up -d pgadmin`.

Migrations (when implemented): `docker compose run --rm migrate`.

### 6.3 Production / Server

- Image stages: `dev`, `build`, `production` (non-root `node`, `tini` PID 1, healthcheck). Production limits: 1 CPU / 512 MB; Node heap 384 MB; `stop_grace_period: 30s`.
- Compose overrides: `docker-compose.prod.yaml` (prod target, no debug port, restart, backup sidecar) + `docker-compose.deploy.yaml` (pull prebuilt image by digest).
- `deploy.sh` (on server): pull â†’ start PG/Redis/backup â†’ pre-migration `pg_dump` â†’ run migrations â†’ start API â†’ record `.candidate_image`. `./deploy.sh confirm` marks known-good; `./deploy.sh rollback` swaps to last known-good image. **Schema is not rolled back** â€” migrations must be expand/contract and backward compatible.
- Rollback state files: `.candidate_image`, `.good_image` (gitignored); lock: `.deploy.lock`; dumps: `${BACKUP_DIR}/pre-migrate/*.dump`.

### 6.4 CI/CD Commands (reference)

- CI: `.github/workflows/ci.yml` (active on every push/PR).
- CD: `.github/workflows/cd.yml` (manual only; builds once on `main`, Trivy HIGH/CRITICAL gate, digest deploy, staging/prod environments, smoke test, confirm/rollback).

---

## 7. Fragile Areas & Do-Not-Touch Rules

**Never change without explicit design approval + tests + `AGENT.md` update:**

1. **State machine** (`docs/design/state-payment.puml`, `src` future implementation): only the transitions in Â§4.2. `Completed`/`Rejected`/`Refunded` are terminal. No `Unknown â†’ Refunded`.
2. **Ledger/audit immutability:** never add `UPDATE`/`DELETE` paths for `ledger_entries` or `audit_logs`; never add mutable wallet balance columns. Corrections are reversing entries.
3. **Money arithmetic:** never use floating point; never change `HALF_UP`/2 dp/EGP without a requirements change.
4. **Idempotency:** never bypass the composite key check; never create a second payment/hold/ledger entry for a replay; preserve 24 h TTL and `409` semantics.
5. **Fixed core rules:** 40% commission, 10 s timeout, velocity >5/60 s â†’ 10 min, re-query 1/5/15 m, notification 4 attempts. These are **not** admin-editable.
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
| 2026-12-17 | OpenCode | Fixed full-stack Docker startup: `AuthModule` now constructs `ScryptPasswordHasher` with a factory because its constructor takes plain optional parameters, not injectable providers. Verified production image build, Compose `--wait`, smoke test, migrations, lint, build and 192 unit tests. | `src/modules/auth/auth.module.ts`, `AGENT.md` |
| 2026-12-17 | OpenCode | Fixed Nest DI startup failure after the integration merge by providing `SystemClock`/`CLOCK_PORT` in `CatalogModule`, `SystemConfigModule` and `LedgerModule`, and importing `AccountsModule` into `LedgerModule` for `ACCOUNT_QUERY_PORT`. | `src/modules/catalog/catalog.module.ts`, `src/modules/system-config/system-config.module.ts`, `src/modules/ledger/ledger.module.ts` |
| 2026-12-17 | OpenCode | Merged `main` with `feat/biller-catalog-admin-support-reports` into a new integration branch; combined AppModule wiring (domain modules plus `BillerIntegrationModule.forRoot()`), environment settings, scripts, dependencies, Jest roots and build excludes without changing either implementation. | `.env.example`, `AGENT.md`, `jest.config.js`, `package.json`, `src/app.module.ts`, `tsconfig.build.json` |
| 2026-12-16 | OpenCode (Issue 1 catalog/admin/support/reports) | Implemented Issue 1 scope on branch `feat/biller-catalog-admin-support-reports` (based on `feat/accounts-wallets-ledger`): added catalog module (GET /catalog/billers, admin biller/service/field/promotion CRUD), system-config module (GET/PATCH /admin/config/:key, GET /admin/reports/daily-totals), support module (GET /support/payments/:reference, POST /support/accounts/:id/block|unblock). Added migration `1765400004000-CreateCatalogAndConfigSchema.ts` for `billers`, `biller_services`, `biller_input_fields`, `promotions`, `system_configurations` with seeded editable fee/limit keys. Extended contracts/errors/audit actions; RolesGuard audits denied role access (authenticated actor); AccountsService.unblock accepts reason and no-ops when already active. Support history/report SQL tolerates missing payment-domain tables until dependent issues land. | `AGENT.md`, `src/app.module.ts`, `src/common/contracts/*`, `src/common/errors/errors.ts`, `src/modules/accounts/accounts.service.ts`, `src/modules/auth/auth.guards.ts`, `src/modules/catalog/**`, `src/modules/system-config/**`, `src/modules/support/**`, `src/database/migrations/1765400004000-CreateCatalogAndConfigSchema.ts`, `test/**` |
| 2026-12-17 | OpenCode | Merged `main` into `feat/issue-29-biller-adapters`; preserved both branches biller env settings, kept local mock-stack defaults, narrowed the Compose guard to allow only `mock-*` biller services, and expanded Jest coverage globs to the domain/biller modules. | `.env.example`, `package.json`, `src/biller-integration/biller-integration.module.spec.ts`, `AGENT.md` |
| 2026-12-11 | OpenCode (initial analysis) | Created `AGENT.md`; documented target architecture from 9 PlantUML diagrams + requirements, mapped current NestJS skeleton, recorded 12 diagramâ†”code discrepancies, invariants, workflows, conventions, and guardrails. No application source modified. | `AGENT.md` |
