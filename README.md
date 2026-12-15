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

```bash
cp .env.example .env    # set DB_PASSWORD/JWT_SECRET/BILLER_CALLBACK_HMAC_SECRET (CHANGE_ME placeholders must be replaced)
docker compose up -d --build --wait
curl http://localhost:3000/health
```

Expected health response: `{"status":"ok","uptime":...}`.

The local stack starts:
- API (`http://localhost:3000`, localhost-bound inspector on `127.0.0.1:9229`)
- PostgreSQL (localhost-bound `${DB_PORT_HOST:-5432}`)
- Redis (internal only, no host port)
- Mock billers (localhost-bound):
  - ElectroCo: `http://127.0.0.1:${MOCK_ELECTROCO_PORT:-18081}/health`
  - AquaCo: `http://127.0.0.1:${MOCK_AQUACO_PORT:-18082}/health`
  - TopUpNet: `http://127.0.0.1:${MOCK_TOPUPNET_PORT:-18083}/health`
  - NetCo: `http://127.0.0.1:${MOCK_NETCO_PORT:-18084}/health`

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
