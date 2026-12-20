# PayLink - Advanced Software Assignment

PayLink is a bill-payment and wallet backend. This repository contains the
requirements/design artifacts and a runnable Docker/CI foundation (NestJS API,
PostgreSQL, Redis, and mock biller services) for local and deployment workflows.

## Stack

- Node.js 22 + NestJS (TypeScript)
- PostgreSQL 16 (source of truth) and Redis 7 (job/queue layer)
- Mock biller services (ElectroCo, AquaCo, TopUpNet, NetCo) for local integration
- Docker Compose for local development and production overrides
- GitHub Actions for build, lint, test, coverage and a Compose smoke test

## Run locally from a clean clone

Requirements: Node.js 22 and Docker with Compose v2.

```bash
npm run setup      # creates .env with generated secrets (once)
npm run stack:up   # builds images, runs migrations, starts the stack
```

`npm run setup` copies `.env.example` to `.env` and replaces every
`CHANGE_ME` with a generated secret; it never overwrites an existing `.env`.
`npm run stack:up` starts PostgreSQL/Redis, applies migrations and starts the
API, worker and mock services with a health wait.

Expected health response at `http://127.0.0.1:3000/health`:
`{"status":"ok","uptime":...}`.

Manual equivalent (if you prefer raw Compose):

```bash
cp .env.example .env    # replace CHANGE_ME values
docker compose up -d --build --wait
docker compose --profile migrate run --rm --build migrate
```

The local stack starts:
- API (`http://localhost:3000`, localhost-bound inspector on `127.0.0.1:9229`)
- PostgreSQL (localhost-bound `${DB_PORT_HOST:-5432}`)
- Redis (internal only, no host port)
- Mock billers (localhost-bound):
  - ElectroCo: `http://127.0.0.1:${MOCK_ELECTROCO_PORT:-18081}/health`
  - AquaCo: `http://127.0.0.1:${MOCK_AQUACO_PORT:-18082}/health`
  - TopUpNet: `http://127.0.0.1:${MOCK_TOPUPNET_PORT:-18083}/health`
  - NetCo: `http://127.0.0.1:${MOCK_NETCO_PORT:-18084}/health`
  - SMS gateway: `http://127.0.0.1:${MOCK_SMS_PORT:-18085}/health`

Run migrations (safe no-op until the DB module/data source is present):

```bash
docker compose run --rm migrate
```

Smoke-test the full local stack (API + mock billers):

```bash
bash scripts/smoke-test.sh http://127.0.0.1:3000
```

To stop and remove volumes: `docker compose down -v`.

Optional pgAdmin (dev only):

```bash
# set PGADMIN_EMAIL and PGADMIN_PASSWORD in .env first
docker compose -f docker-compose.yaml -f docker-compose.tools.yaml up -d pgadmin
```

## Demo web UI (optional)

A small, dependency-free web UI lives in `ui/` (plain HTML/CSS/JavaScript, no
build step). It talks to the real API — no mock data is baked in.

```bash
npm run ui        # serves ui/ at http://localhost:5173 (UI_PORT / UI_HOST to override)
```

Keep the API stack running (`npm run stack:up`) and open
`http://localhost:5173`. The API base URL defaults to `http://localhost:3000`
(`ui/config.js`) and can be changed on the login/account screen. The API allows
CORS from localhost origins; set `CORS_ORIGINS` (comma-separated) in `.env` for
any other origin.

What it covers:
- **Login / Register** — self-registration creates a `CUSTOMER`; AGENT, SUPPORT,
  FINANCE_ANALYST, AUDITOR and ADMIN accounts are provisioned server-side and
  log in through the same form. Shows the signed-in user/role, token countdown
  with auto-refresh, and logout.
- **Wallet & Ledger** — available/held EGP balances, card top-up (test PANs
  such as `4111111111111111`), agent cash top-up (AGENT role), paginated ledger
  history. Balances refresh automatically after each payment, when a decision
  is made in the Company Portal, and every time the screen is opened.
- **Bill Inquiry** — active billers from the live catalog with dynamic input
  fields and a quote breakdown (bill amount, fee, total). Customers do not type
  a subscriber id: the signed-in account mobile is used automatically. Agents
  still enter the subscriber details (plus an optional customer account id).
  `TOPUPNET` with a `01…` mobile and `50.00` is the reliable demo path. The
  seeded `ELECTROCO`/`AQUACO` fee config must be fixed via
  `PATCH /admin/billers/:id` before their quotes work. Billers added through
  the admin catalog without a dedicated integration use a generic demo adapter
  (the requested amount, or 200.00, becomes the bill amount).
- **Pay Bill** — `POST /payments` with an auto-generated, editable
  `Idempotency-Key`; handles `200` (COMPLETED / REFUNDED), `202` (UNKNOWN /
  FUNDS_HELD), `422` (REJECTED + reason) and `409` conflicts distinctly, with
  a *Retry with exact same key* replay button.
- **Payment Timeline** — full lifecycle, transitions, ledger entries, callbacks
  and requery attempts. Authoritative lookup uses `GET /support/payments/:reference`
  (SUPPORT role only); other roles see their last `POST /payments` response,
  as the API has no customer-facing payment lookup.
- **Support & Admin** — role-gated: payment lookup and account block/unblock
  (SUPPORT), settlement CSV import (ADMIN / FINANCE_ANALYST), Batch payments
  (choose the company/biller, upload the daily batch and import its result file,
  ADMIN / FINANCE_ANALYST), audit log search (ADMIN / AUDITOR), daily totals,
  biller/service catalog management (with fee fields that follow the selected
  fee strategy), runtime fee/limit configuration and Basic → Verified request
  review or direct verification (ADMIN). NetCo payments are accepted or refused
  through the batch tab (`POST /reconciliation/batches/:billerCode` then
  `.../results`), not the TopUpNet callback.
- **Account & Session** — a CUSTOMER can request a Verified upgrade and see its
  status; an admin approves or declines it (or verifies the account directly).
- **Company Portal (demo)** — a **separate page** at
  `http://localhost:5173/company.html` (also `/company`; linked from the sidebar,
  the Account screen and the Pay Bill result) that simulates a company's own
  back office. Choose the company you work for — the list starts from the public
  biller catalog (`GET /catalog/billers`) and you can add more companies by name
  and biller code, or re-sync the catalog. Each company only ever sees and
  resolves **its own requests** (bills paid to its biller code from this browser).
  Paying a `TOPUPNET` bill returns `202 UNKNOWN`; the Pay Bill result links
  straight to `company.html?ref=<paymentRef>` with the owning company and request
  preselected, where you choose *Accept bill* (`CONFIRMED` → `COMPLETED`) or
  *Decline bill* (`REFUSED` → `FAILED` → `REFUNDED`, funds released). Once
  resolved, the same subscriber number can be paid again. The local UI server
  (`ui/serve.js`, endpoint `POST /__sim/callback`) builds the TopUpNet outcome
  callback, signs it with `BILLER_CALLBACK_HMAC_SECRET` from its own environment
  or the repo `.env`, and posts it to the API's `POST /callbacks/topupnet`; the
  secret is never sent to the browser. No PayLink role "confirms" a payment in
  normal use — this page only stands in for the company's system and does
  nothing in production. Companies and the per-company request list are stored
  in this browser (`localStorage`). Restart `npm run ui` after pulling changes
  so it serves the page alias and the simulator endpoint.

Navigation is role-aware: `CUSTOMER` and `AGENT` accounts get Wallet & Ledger
and Pay Bill; staff roles (`ADMIN`, `SUPPORT`, `FINANCE_ANALYST`, `AUDITOR`) do
not see those screens at all (the API restricts them to customer/agent accounts)
and instead land on Support & Admin, with Bill Inquiry's catalog, Timeline and
Account still available.

Errors returned by the API are shown verbatim in banners, along with the HTTP
status code, error `code`, `message` and any `details`.

## CI

Every push and pull request runs `.github/workflows/ci.yml`:

1. `npm ci` -> `npm run lint` -> `npm run build`
2. `npm test -- --ci --coverage --runInBand` (coverage artifact uploaded)
3. build the production Docker image (not pushed)
4. `docker compose config`, `docker compose up -d --build --wait`
5. smoke test API + all mock billers (`scripts/smoke-test.sh`)

## Production deployment (gated)

Production deploy is handled by `.github/workflows/cd.yml` and `deploy.sh` (manual dispatch / configured environments).

Required GitHub environment/secret prerequisites before enabling automated deploys:
- Environments: `staging` and/or `production` (production should require reviewers)
- Secrets: `STAGING_HOST`/`PRODUCTION_HOST`, `DEPLOY_USER`, `STAGING_SSH_KEY`/`PRODUCTION_SSH_KEY`, `GHCR_PULL_USER`, `GHCR_PULL_TOKEN`
- Vars: `STAGING_URL`/`PRODUCTION_URL`, `DEPLOY_PATH`
- Server-side `.env` provisioned once at `$DEPLOY_PATH/.env` (not managed by CI)

Deployment flow:
- Build/scan/push immutable image (main) or promote an existing commit image (tag)
- Copy compose/deploy files to server
- Run `deploy.sh` (pre-migration backup, `migrate`, then API rollout with health wait)
- Smoke-test `/health`; production confirms known-good image only after smoke passes
- Roll back app image with `./deploy.sh rollback` (schema is not rolled back; restore pre-migration dump if needed)

## Rollback

Local rollback is `docker compose down -v` followed by re-running the commands above.

Production rollback (image only):

```bash
./deploy.sh rollback
```

If a migration must be reversed, restore the latest pre-migration dump from `${BACKUP_DIR:-./backups}/pre-migrate/`.

## Documentation

- `docs/requirements.md` - 27 active user stories, 12 NFRs, resolved ambiguities
- `docs/design/` - PlantUML source files (use case, class, sequences, state, ER)
- `docs/prompt-log.md` - AI prompt log with accepted and corrected answers
- `docs/phase2-report.md` - final Phase 2 report (architecture, patterns, tests, pipeline, AI lessons)
- `docs/deployment-comparison.md` - local deployment vs two cloud options
- `docs/testing-evidence.md` - TDD cycles, hard cases, E2E and load evidence
- `docs/electroco-v2-proof.md` - ElectroCo v2 change isolation and exact changed files
- `docs/deployment.md` - local deploy and rollback runbook
- `docs/adr/` - architecture decision records
