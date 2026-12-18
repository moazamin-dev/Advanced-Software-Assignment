#!/usr/bin/env bash
# Full-stack hard-case runner: Compose stack + migrations + admin bootstrap +
# opt-in E2E Jest suite. Results are saved to docs/e2e-results.txt.
# `set -o pipefail` is intentionally omitted for Git Bash compatibility.
set -eu

base_url="${BASE_URL:-http://127.0.0.1:3000}"

# Git Bash cannot reliably pass exported variables to native Windows binaries
# (node.exe, docker.exe), so values are handed over through files: a BOM/CRLF
# cleaned copy of .env for Compose interpolation and .e2e.env for Jest.
compose_env=".compose.env"
e2e_env=".e2e.env"
cleanup() { rm -f "$compose_env" "$e2e_env"; }
trap cleanup EXIT

tr -d '\357\273\277\r' <.env >"$compose_env"
set -a
. "$compose_env"
set +a

# Fast retry delays keep the SMS-outage hard case to a few seconds; the
# production defaults stay 10/45/150 when the runner is not used.
retry_delays="${NOTIFICATION_RETRY_DELAYS_SECONDS:-0.2,0.2,0.2}"
if ! grep -q '^NOTIFICATION_RETRY_DELAYS_SECONDS=' "$compose_env"; then
  printf 'NOTIFICATION_RETRY_DELAYS_SECONDS=%s\n' "$retry_delays" >>"$compose_env"
fi

# Local-only admin defaults when .env has no bootstrap admin configured.
admin_mobile="${INITIAL_ADMIN_MOBILE:-01000000001}"
admin_password="${INITIAL_ADMIN_PASSWORD:-AdminPassw0rd!}"
admin_name="${INITIAL_ADMIN_NAME:-E2E Admin}"

{
  echo "E2E_BASE_URL=${base_url}"
  echo "E2E_ADMIN_MOBILE=${admin_mobile}"
  echo "E2E_ADMIN_PASSWORD=${admin_password}"
  echo "E2E_TEST_PAN=${CARD_TEST_PANS%%,*}"
  echo "E2E_CALLBACK_SECRET=${BILLER_CALLBACK_HMAC_SECRET:-}"
  echo "E2E_SMS_MOCK_URL=${SMS_MOCK_URL:-http://127.0.0.1:18085}"
  echo "DB_USER=${DB_USER:-}"
  echo "DB_NAME=${DB_NAME:-}"
} >"$e2e_env"

echo "Starting PayLink stack..."
docker compose --env-file "$compose_env" up -d

wait_http() {
  label="$1"
  url="$2"
  for _ in $(seq 1 48); do
    if curl -fsS "$url" >/dev/null 2>&1; then
      echo "${label} ready."
      return 0
    fi
    sleep 5
  done
  echo "${label} did not become healthy in time" >&2
  return 1
}

wait_http "API" "${base_url}/health"
for port in 18081 18082 18083 18084 18085; do
  wait_http "mock on ${port}" "http://127.0.0.1:${port}/health"
done

echo "Running migrations..."
docker compose --env-file "$compose_env" exec -T api npm run migration:run:compose

echo "Bootstrapping admin account..."
docker compose --env-file "$compose_env" exec -T \
  -e INITIAL_ADMIN_MOBILE="$admin_mobile" \
  -e INITIAL_ADMIN_PASSWORD="$admin_password" \
  -e INITIAL_ADMIN_NAME="$admin_name" \
  api npm run bootstrap:admin

echo "Running E2E hard cases..."
mkdir -p docs
set +e
npx jest --config jest.e2e.config.js --runInBand "$@" >docs/e2e-results.txt 2>&1
status=$?
set -e
cat docs/e2e-results.txt
exit "$status"
