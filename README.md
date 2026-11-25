# PayLink — Advanced Software Assignment

PayLink is a bill-payment and wallet backend. This repository currently contains the
**Phase 1 deliverables**: requirements pack, design pack, prompt log and a runnable
Docker/CI foundation (an empty NestJS application plus PostgreSQL and Redis).

## Stack

- Node.js 22 + NestJS (TypeScript)
- PostgreSQL 16 (source of truth) and Redis 7 (job/queue layer)
- Docker Compose for local development
- GitHub Actions for build, lint, test, coverage and a Compose health smoke test

## Run locally from a clean clone

```bash
cp .env.example .env    # set DB_PASSWORD; CHANGE_ME values are placeholders
docker compose up -d --build --wait
curl http://localhost:3000/health
```

Expected health response: `{"status":"ok","uptime":...}`. The API root (`/`) returns a
short greeting. To stop and remove volumes: `docker compose down -v`.

Optional pgAdmin (dev only):

```bash
# set PGADMIN_EMAIL and PGADMIN_PASSWORD in .env first
docker compose -f docker-compose.yaml -f docker-compose.tools.yaml up -d pgadmin
```

## CI

Every push and pull request runs `.github/workflows/ci.yml`:

1. `npm ci` → `npm run lint` → `npm run build`
2. `npm test -- --ci --coverage --runInBand` (coverage artifact uploaded)
3. build the production Docker image (not pushed)
4. `docker compose config`, `docker compose up -d --build --wait`, then `curl /health`

The CD workflow is parked until Phase 2 credentials and a deployment environment exist.

## Rollback

Local rollback is `docker compose down -v` followed by re-running the commands above.
The production `deploy.sh` rollback path is reserved for Phase 2 (`./deploy.sh rollback`).

## Documentation

- `docs/requirements.md` — 27 active user stories, 12 NFRs, resolved ambiguities
- `docs/design/` — PlantUML source files (use case, class, sequences, state, ER)
- `docs/prompt-log.md` — AI prompt log with accepted and corrected answers
