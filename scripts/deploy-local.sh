#!/usr/bin/env bash
# Local deployment for the main branch (no hosted runner required).
#
#   ./scripts/deploy-local.sh
#
# What it does, in order:
#   1. records the currently running API image as the rollback target
#   2. builds the API + migration image from the current checkout
#   3. starts Postgres/Redis, applies migrations, then restarts the API
#   4. waits for GET /health and keeps the new image only if it turns healthy
#   5. restores the recorded image when the build, migration or health check fails
#
# The database schema is NOT rolled back (expand/contract migrations only);
# restore a pre-migration dump if a migration must be undone.
#
# Requirements: Docker + Compose v2, curl, a provisioned .env (see .env.example).
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE=(docker compose)
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${API_PORT:-3000}/health}"
HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-180}"
API_IMAGE_NAME="${API_IMAGE_NAME:-paylink-api}"
ROLLBACK_TAG="${API_IMAGE_NAME}:local-rollback"
REVISION="$(git rev-parse --short HEAD 2>/dev/null || echo manual)"
CANDIDATE_TAG="${API_IMAGE_NAME}:local-${REVISION}"

log() { printf '[deploy-local] %s\n' "$*"; }

[[ -f .env ]] || { log ".env is missing; copy .env.example and fill it in first"; exit 1; }
command -v docker >/dev/null || { log "docker is required"; exit 1; }
command -v curl >/dev/null || { log "curl is required"; exit 1; }

had_previous=false
current_id="$(docker compose ps -q api 2>/dev/null || true)"
if [[ -n "${current_id}" ]]; then
  current_image="$(docker inspect -f '{{.Image}}' "${current_id}")"
  docker tag "${current_image}" "${ROLLBACK_TAG}"
  had_previous=true
  log "Recorded rollback image ${ROLLBACK_TAG} (${current_image})"
else
  log "No running API container; rollback will only stop the failed stack"
fi

rollback() {
  log "Deployment failed - rolling back"
  if [[ "${had_previous}" == "true" ]]; then
    docker tag "${ROLLBACK_TAG}" "${API_IMAGE_NAME}"
    "${COMPOSE[@]}" up -d --no-build --no-deps --force-recreate --wait api || true
    log "Restored ${ROLLBACK_TAG} as ${API_IMAGE_NAME}"
  else
    "${COMPOSE[@]}" stop api worker || true
  fi
}
trap 'rc=$?; if [[ $rc -ne 0 ]]; then rollback; fi; exit $rc' ERR

log "Building API, migration and worker images (${CANDIDATE_TAG})"
"${COMPOSE[@]}" build api migrate worker

log "Starting Postgres and Redis"
"${COMPOSE[@]}" up -d --wait postgres redis

log "Applying migrations"
"${COMPOSE[@]}" --profile migrate run --rm migrate

log "Starting API and worker"
"${COMPOSE[@]}" up -d --wait api worker

log "Waiting for ${HEALTH_URL} (up to ${HEALTH_TIMEOUT_SECONDS}s)"
deadline=$(( $(date +%s) + HEALTH_TIMEOUT_SECONDS ))
until curl -fsS "${HEALTH_URL}" >/dev/null 2>&1; do
  if (( $(date +%s) >= deadline )); then
    log "Health check did not pass before the timeout"
    false
  fi
  sleep 5
done

docker tag "${API_IMAGE_NAME}" "${CANDIDATE_TAG}"
log "Healthy. Deployed ${CANDIDATE_TAG}"
log "Rollback command: docker tag ${ROLLBACK_TAG} ${API_IMAGE_NAME} && docker compose up -d --no-build --no-deps --force-recreate --wait api"
