# ADR-0006: Isolate biller protocols behind adapters

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

Each biller speaks something different: ElectroCo REST/JSON, AquaCo SOAP/XML,
TopUpNet REST, NetCo CSV batch. A protocol or vendor change must not ripple
into payments, ledger or pricing.

## Decision

`src/biller-integration` owns the `BillerAdapter` contract
(`inquire`, `pay`, `queryStatus`), one adapter per biller, a registry keyed by
biller code, and `BillerFacade` as the only entry point. The payment domain
depends on the facade/gateway abstraction, never on a provider class. Adding a
biller means adding an adapter + registry entry + configuration only.

## Consequences

- Provider changes are contained in one folder with its own tests/fixtures.
- The same facade applies the live 10 s timeout and maps indeterminate
  outcomes to `UNKNOWN` consistently.
- Adapters are thin: mapping and protocol details are separate files.
- Cross-biller behaviour (timeout policy, batch policy) is shared, not copied.

Proof of the boundary: `docs/electroco-v2-proof.md`.
