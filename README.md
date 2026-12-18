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
- `docs/deployment.md` - local runner, deploy and rollback runbook
- `docs/adr/` - architecture decision records
