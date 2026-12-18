# ADR-0001: Modular monolith with bounded contexts

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

The assignment scope (accounts, wallets, ledger, payments, billing, biller
integration, notifications, reconciliation, audit) is one deployable product
with strong transactional invariants between modules. Splitting into services
this early would turn in-process transactions into distributed sagas and add
operational cost without a scaling driver.

## Decision

One NestJS application, organised by module (`src/modules/*`) with explicit
contracts: services depend on ports/tokens (`src/common/contracts`), not on
each other's repositories. Biller protocols live in `src/biller-integration`
behind `BillerAdapter` and are reached through `BillerFacade`.

## Consequences

- Money movements stay inside a single PostgreSQL transaction.
- Module boundaries are enforced by review, dependency direction and narrow
  exported providers, not by the network.
- A module can be extracted later (starting with notifications or biller
  integration) because callers already depend on interfaces.
- One deployment unit means one build, one migration set and one health check.
