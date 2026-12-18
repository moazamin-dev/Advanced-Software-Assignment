# ADR-0010: Immutable images, backward-compatible migrations

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

Rollback must be fast and predictable. Rebuilding "the previous commit" may not
reproduce the exact artefact, and rolling the schema back is risky once new code
has written data.

## Decision

CI builds one production image; CD deploys it by digest (never by a mutable
tag). Before migrating, `deploy.sh` takes a logical PostgreSQL dump. Migrations
run before the new API takes traffic and must be expand/contract
(backward-compatible), because rollback swaps only the image. A deploy is
confirmed as known-good only after the external health check passes.

## Consequences

- Rollback is a single image swap (`deploy.sh rollback`) and is fast.
- Schema changes need at least two releases when removing/renaming columns.
- The pre-migration dump is the only way back for a destructive migration, and
  restoring it is a manual, documented step.
- The local path (`scripts/deploy-local.sh`) applies the same health-gate and
  rollback discipline without a hosted runner.
