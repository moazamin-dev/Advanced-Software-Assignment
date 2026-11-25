#!/usr/bin/env bash
# Runs ON THE SERVER (copied by the CD pipeline).
#   ./deploy.sh            deploy $API_IMAGE: bootstrap deps -> pre-migration dump -> migrate -> start api
#   ./deploy.sh confirm    mark the image from the last deploy as known-good (call AFTER the smoke test)
#   ./deploy.sh rollback   restart the last known-good image
#
# Required env (deploy): API_IMAGE (image@sha256:digest), GHCR_USER, GHCR_PULL_TOKEN
# Required file:         ./.env (app secrets; provisioned once by an operator, see .env.example)
# State files:           .candidate_image (last deployed) / .good_image (last confirmed good)
set -euo pipefail
cd "$(dirname "$0")"

COMPOSE="docker compose -f docker-compose.yaml -f docker-compose.prod.yaml -f docker-compose.deploy.yaml"

# One deploy/confirm/rollback at a time (needs flock from util-linux)
exec 9>.deploy.lock
flock -n 9 || { echo "Another deploy/rollback is already running"; exit 1; }

if [[ "${1:-}" == "confirm" ]]; then
  [[ -s .candidate_image ]] || { echo "No deployed image recorded; nothing to confirm"; exit 1; }
  cp .candidate_image .good_image
  echo "Confirmed known-good image: $(cat .good_image)"
  exit 0
fi

if [[ "${1:-}" == "rollback" ]]; then
  [[ -s .good_image ]] || { echo "No known-good image recorded; manual intervention required"; exit 1; }
  export API_IMAGE="$(cat .good_image)"
  echo "Rolling back api to last known-good image: ${API_IMAGE}"
  $COMPOSE up -d --no-deps --wait api
  echo "NOTE: the database schema is NOT rolled back (migrations must be backward compatible)."
  echo "      If a migration must be undone, restore from ${BACKUP_DIR:-the backup dir}/pre-migrate/*.dump."
  exit 0
fi

: "${API_IMAGE:?API_IMAGE is required}"
: "${GHCR_USER:?GHCR_USER is required}"
: "${GHCR_PULL_TOKEN:?GHCR_PULL_TOKEN is required}"
[[ -f .env ]] || { echo ".env is missing on this server; provision it first"; exit 1; }

# Long-lived READ-ONLY token (not the job's GITHUB_TOKEN) so later manual
# restarts with pull_policy: always keep working.
echo "${GHCR_PULL_TOKEN}" | docker login ghcr.io -u "${GHCR_USER}" --password-stdin

export API_IMAGE
$COMPOSE pull api migrate

# Bootstrap: first deploy has no Postgres/Redis yet. Wait until healthy.
$COMPOSE up -d --wait postgres redis postgres-backup

# Safety net: logical dump BEFORE any migration (rollback only swaps the image,
# never the schema). Abort the deploy if the dump fails. Keep the newest 10.
BACKUP_DIR="$(grep -E '^BACKUP_DIR=' .env | tail -n1 | cut -d= -f2- | sed 's/[[:space:]]*#.*$//' || true)"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "${BACKUP_DIR}/pre-migrate"
OUT="${BACKUP_DIR}/pre-migrate/$(date -u +%Y%m%dT%H%M%SZ).dump"
echo "Pre-migration dump -> ${OUT}"
if ! $COMPOSE exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "${OUT}.partial"; then
  rm -f "${OUT}.partial"
  echo "Pre-migration dump FAILED; aborting deploy before touching the schema"
  exit 1
fi
mv "${OUT}.partial" "${OUT}"
ls -1t "${BACKUP_DIR}"/pre-migrate/*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f --

# Migrations BEFORE the new API takes traffic. Must be backward compatible
# (expand/contract) because rollback only swaps the image, not the schema.
$COMPOSE run --rm migrate

# Start new api and wait for its healthcheck (non-zero exit if it never turns healthy)
$COMPOSE up -d --no-deps --wait api

# Remember what we deployed; it only becomes the rollback target after `./deploy.sh confirm`
echo "${API_IMAGE}" > .candidate_image

# Only prune dangling images older than 7 days
docker image prune -f --filter "until=168h"
