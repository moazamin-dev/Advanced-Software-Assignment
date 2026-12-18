#!/usr/bin/env bash
# CI/local smoke test: verify the full required local stack is up.
set -euo pipefail

base_url="${1:-http://127.0.0.1:3000}"
mock_ports=(18081 18082 18083 18084 18085)

echo "Checking API health at ${base_url}/health ..."
for i in $(seq 1 24); do
  if curl -fsS "${base_url}/health" >/tmp/paylink-health.json; then
    cat /tmp/paylink-health.json
    echo
    break
  fi
  echo "Waiting for API... ($i/24)"
  sleep 5
  if [ "$i" -eq 24 ]; then
    echo "API did not become healthy in time" >&2
    exit 1
  fi
done

echo "Checking mock billers..."
for port in "${mock_ports[@]}"; do
  echo "- mock biller on 127.0.0.1:${port}/health"
  curl -fsS "http://127.0.0.1:${port}/health"
  echo
done

echo "Smoke test passed."
