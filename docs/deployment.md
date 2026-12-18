# Deployment

## Environments

| Environment | Trigger | Where it runs | Image |
|---|---|---|---|
| Local | push to `main` (or manual) | the machine hosting the local stack | built from the checkout |
| Staging | `cd.yml` (workflow_dispatch; hosted triggers parked) | staging server over SSH | GHCR digest |
| Production | `cd.yml` on a `v*.*.*` tag after approval | production server over SSH | the same GHCR digest promoted from staging |

## Local deployment (no hosted runner)

`.github/workflows/deploy-local.yml` runs on a self-hosted runner with labels
`[self-hosted, paylink-local]` and calls:

```bash
bash scripts/deploy-local.sh
```

The script is also the manual fallback and is safe to run from the repository
root:

1. records the running API image as `paylink-api:local-rollback`
2. builds the API, worker and migration images
3. starts Postgres/Redis, applies migrations
4. restarts API and worker and waits for `GET /health`
5. on any failure restores the recorded image (or stops the stack if there was
   nothing running before)

Requirements: Docker + Compose v2, `curl`, and a provisioned `.env`
(`cp .env.example .env`, fill secrets; never commit it).

### Self-hosted runner setup

The runner package is installed on this machine at `C:\Users\Asus\actions-runner`
(v2.339.1, Windows x64). Registration is the only remaining manual step because
it needs a one-time token from GitHub:

1. Open the repository on GitHub → Settings → Actions → Runners → New
   self-hosted runner (Windows), or call the registration-token API with an
   admin token.
2. Register with the `paylink-local` label (`self-hosted` is automatic):

   ```powershell
   cd C:\Users\Asus\actions-runner
   .\config.cmd --url https://github.com/moazamin-dev/Advanced-Software-Assignment `
     --token <REGISTRATION_TOKEN> --name paylink-local --labels paylink-local --work _work
   ```

3. Run it interactively with `.\run.cmd`, or install it as a service
   (`.\svc.cmd install` then `.\svc.cmd start`, needs an elevated shell).

The runner needs `docker`, `curl` and `bash` on PATH. On this Windows machine
`bash` is WSL bash, which reaches Docker Desktop through its integration.

The deploy workflow needs the `.env` on every run because `actions/checkout`
cleans untracked files. Set the repository variable `PAYLINK_ENV_FILE` to the
provisioned file's path as seen by bash (for example
`/mnt/c/Users/Asus/paylink-deploy.env`); the workflow copies it into the
workspace before deploying.

### Deploy and rollback evidence

Verified locally on 2026-12-18 at commit `d3a89ab` with
`bash scripts/deploy-local.sh` (see `docs/deploy-local-evidence.md`): the
migration step applied cleanly, the API became healthy and was tagged
`paylink-api:local-d3a89ab`; a second run forced the health gate to fail
(`HEALTH_URL=http://127.0.0.1:1/health`) and the script restored the recorded
`paylink-api:local-rollback` image, after which `/health` returned 200 again.
The GitHub-hosted `deploy-local.yml` run on `main` still needs the registered
runner plus this branch merged.

### Rollback

Automatic on a failed build, migration or health check. Manual:

```bash
docker tag paylink-api:local-rollback paylink-api
docker compose up -d --no-build --no-deps --force-recreate --wait api
```

The database schema is **not** rolled back. Migrations must be
expand/contract; restore a pre-migration dump if a migration must be undone.

## Server deployment (staging/production)

`deploy.sh` runs on the server (copied by `.github/workflows/cd.yml`):

```bash
./deploy.sh            # dump -> migrate -> start api -> record candidate
./deploy.sh confirm    # after the external smoke test: candidate becomes known-good
./deploy.sh rollback   # restart the last known-good image
```

- `API_IMAGE` must be an immutable `image@sha256:digest`.
- A pre-migration `pg_dump` is written to `${BACKUP_DIR}/pre-migrate/` (newest 10
  kept) and the deploy aborts if it fails.
- `confirm` is only called after `/health` passes from the CD job; otherwise the
  image-rollback step runs.
- `.env` is provisioned once by an operator on the server (mode 600) and is
  never copied by CI.

## Health and failure behaviour

- API health: `GET /health` (Compose healthcheck + external smoke test).
- A failed health check blocks confirmation and triggers rollback.
- Redis loss is safe: queues are hints and are rebuilt from PostgreSQL.
- Worker and API use the same image and configuration; the worker is toggled by
  `WORKER_ENABLED=true`.
