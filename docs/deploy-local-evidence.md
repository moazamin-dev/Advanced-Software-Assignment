# Local deploy and rollback evidence

Date: 2026-12-18
Commit: `d3a89ab` (`phase2-deliverables`)
Environment: Windows 11, Docker Desktop (Linux engine), WSL bash, Compose v2.
Command wrapper: `bash scripts/deploy-local.sh` with the checkout's `.env`
exported (BOM/CRLF stripped).

## Successful deploy

```text
[deploy-local] Recorded rollback image paylink-api:local-rollback (sha256:9b3a212f...)
[deploy-local] Building API, migration and worker images (paylink-api:local-d3a89ab)
[deploy-local] Starting Postgres and Redis
[deploy-local] Applying migrations
> paylink-backend@0.1.0 migration:run:prod
> typeorm migration:run -d dist/database/data-source.js
No migrations are pending
[deploy-local] Starting API and worker
[deploy-local] Waiting for http://127.0.0.1:3000/health (up to 180s)
[deploy-local] Healthy. Deployed paylink-api:local-d3a89ab
[deploy-local] Rollback command: docker tag paylink-api:local-rollback paylink-api && docker compose up -d --no-build --no-deps --force-recreate --wait api
```

Post-run: `GET /health` returned `200 {"status":"ok",...}`; `docker compose ps`
showed `paylink-api Up (healthy)`.

## Forced failure -> automatic rollback

Run with `HEALTH_URL=http://127.0.0.1:1/health HEALTH_TIMEOUT_SECONDS=10`:

```text
[deploy-local] Recorded rollback image paylink-api:local-rollback (sha256:fc0eb8ea...)
[deploy-local] Building API, migration and worker images (paylink-api:local-d3a89ab)
[deploy-local] Starting Postgres and Redis
[deploy-local] Applying migrations
[deploy-local] Starting API and worker
[deploy-local] Waiting for http://127.0.0.1:1/health (up to 10s)
[deploy-local] Health check did not pass before the timeout
[deploy-local] Deployment failed - rolling back
[deploy-local] Restored paylink-api:local-rollback as paylink-api
```

After the rollback, `paylink-api` was `Up (healthy)` and `GET /health` returned
200 again.

## Build defects fixed while producing this evidence

- `tsconfig.build.json` had no `rootDir`/`include`, so the production image
  emitted `dist/src/main.js` and `dist/database/data-source.js` was missing;
  the migrate container failed with "Unable to open file
  /app/dist/database/data-source.js". Fixed with `rootDir: ./src` and
  `include: ["src/**/*.ts"]`.
- The incremental `tsconfig.build.tsbuildinfo` sat at the repository root and
  was copied into the Docker build context (and survived `dist` cleanup), so
  `tsc` skipped emit in image builds and in the dev watcher after Nest cleared
  `dist`. Fixed by moving it to `dist/tsconfig.build.tsbuildinfo` and ignoring
  `*.tsbuildinfo` in `.gitignore`/`.dockerignore`.

## Remaining for a fully verified main-branch deploy

`main` (`51d343e`) still has both build defects and no registered runner.
After this branch merges and the `[self-hosted, paylink-local]` runner is
registered (token required), the `Local Deploy` workflow on `main` will produce
the hosted-run evidence.
