# ADR-0007: Verify biller callbacks with raw-body HMAC

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

TopUpNet pushes asynchronous payment results. The callback is unauthenticated
by default and can be replayed or forged. Re-serialising JSON before hashing
changes bytes and breaks signatures.

## Decision

The Nest app is created with `rawBody: true`. The callback handler computes
`HMAC-SHA256(rawBody, BILLER_CALLBACK_HMAC_SECRET)` and compares it with the
`X-Signature` header using `timingSafeEqual`. Invalid or missing signatures are
audited and rejected with `401`. A valid callback is deduplicated by payment
reference (first one wins), an unknown reference returns `404`, and a status
that conflicts with an already-final payment is recorded as a discrepancy
instead of mutating the payment.

## Consequences

- Byte-exact body preservation is a hard requirement; no middleware may
  rewrite the body before the handler.
- Callback handling is idempotent and safe to retry from the biller side.
- A shared secret must be rotated through configuration; tests use fixtures.
- Conflicts stay visible for finance instead of being silently "fixed".
