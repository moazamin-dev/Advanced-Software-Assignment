#!/usr/bin/env bash
# Full-stack hard-case runner: Compose stack + migrations + admin bootstrap +
# opt-in E2E Jest suite. Results are saved to docs/e2e-results.txt.
# `set -o pipefail` is intentionally omitted for Git Bash compatibility.
set -eu

base_url="${BASE_URL:-http://127.0.0.1:3000}"

# Host-side migration tooling needs the same DB variables the containers use.
# Strip a possible UTF-8 BOM/CRLF before sourcing (Windows-authored .env).
e2e_env_file="$(mktemp)"
tr -d '\357\273\277\r' <.env >"$e2e_env_file"
set -a
. "$e2e_env_file"
set +a
rm -f "$e2e_env_file"

# Local-only admin defaults when .env has no bootstrap admin configured.
export INITIAL_ADMIN_MOBILE="${INITIAL_ADMIN_MOBILE:-01000000001}"
export INITIAL_ADMIN_PASSWORD="${INITIAL_ADMIN_PASSWORD:-AdminPassw0rd!}"
export INITIAL_ADMIN_NAME="${INITIAL_ADMIN_NAME:-E2E Admin}"

# Fast retry delays keep the SMS-outage hard case to a few seconds while the
# production defaults remain 10/45/150 seconds when this runner is not used.
export NOTIFICATION_RETRY_DELAYS_SECONDS="${NOTIFICATION_RETRY_DELAYS_SECONDS:-0.2,0.2,0.2}"

echo "Starting PayLink stack..."
docker compose up -d

wait_http() {
  label="$1"
  url="$2"
  for i in $(seq 1 48); do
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
docker compose exec -T api npm run migration:run:compose

echo "Bootstrapping admin account..."
docker compose exec -T \
  -e INITIAL_ADMIN_MOBILE="$INITIAL_ADMIN_MOBILE" \
  -e INITIAL_ADMIN_PASSWORD="$INITIAL_ADMIN_PASSWORD" \
  -e INITIAL_ADMIN_NAME="$INITIAL_ADMIN_NAME" \
  api npm run bootstrap:admin

# Expose E2E-specific values to the Jest process without printing secrets.
export E2E_BASE_URL="${base_url}"
export E2E_ADMIN_MOBILE="${INITIAL_ADMIN_MOBILE:-}"
export E2E_ADMIN_PASSWORD="${INITIAL_ADMIN_PASSWORD:-}"
export E2E_TEST_PAN="${CARD_TEST_PANS%%,*}"
export E2E_CALLBACK_SECRET="${BILLER_CALLBACK_HMAC_SECRET:-}"
export E2E_SMS_MOCK_URL="${SMS_MOCK_URL:-http://127.0.0.1:18085}"

echo "Running E2E hard cases..."
echo "DEBUG E2E_BASE_URL=${E2E_BASE_URL:-<empty>} base_url=${base_url:-<empty>}"
mkdir -p docs
set +e
npx jest --config jest.e2e.config.js --runInBand "$@" >docs/e2e-results.txt 2>&1
status=$?
set -e
cat docs/e2e-results.txt
exit "$status"
