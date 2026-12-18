# Architecture Decision Records

Each ADR records one decision that shapes PayLink. Format: Status, Context,
Decision, Consequences. Superseding an ADR means adding a new one, never
rewriting history.

| ADR | Title | Status |
|---|---|---|
| [0001](0001-modular-monolith.md) | Modular monolith with bounded contexts | Accepted |
| [0002](0002-postgres-source-of-truth.md) | PostgreSQL is the source of truth; Redis is transport | Accepted |
| [0003](0003-append-only-ledger.md) | Append-only ledger with database-enforced immutability | Accepted |
| [0004](0004-payment-state-machine.md) | Strict eight-state payment machine | Accepted |
| [0005](0005-idempotency-keys.md) | Composite idempotency keys for money-moving requests | Accepted |
| [0006](0006-biller-integration-boundary.md) | Isolate biller protocols behind adapters | Accepted |
| [0007](0007-callback-raw-body-hmac.md) | Verify biller callbacks with raw-body HMAC | Accepted |
| [0008](0008-money-and-time.md) | Exact decimal money and Cairo business dates | Accepted |
| [0009](0009-unknown-resolution.md) | Resolve UNKNOWN through requery and settlement | Accepted |
| [0010](0010-immutable-images-compatible-migrations.md) | Immutable images, backward-compatible migrations | Accepted |
| [0011](0011-event-driven-evolution.md) | Evolve toward events without breaking the ledger | Accepted |
