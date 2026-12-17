import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive #28 payment schema, aligned with the canonical core/audit/idempotency schema.
 * Shared tables are created with the canonical shape when absent and patched with
 * additive columns when a database already ran the main migrations.
 * Ledger/audit mutation is blocked by DB triggers as well as repository APIs.
 */
export class AddPaymentSchema1710000001000 implements MigrationInterface {
  name = 'AddPaymentSchema1710000001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS wallets (
        id BIGSERIAL PRIMARY KEY,
        account_id BIGINT NOT NULL UNIQUE REFERENCES accounts(id),
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_wallets_currency CHECK (currency = 'EGP')
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS payments (
        id BIGSERIAL PRIMARY KEY,
        payment_ref VARCHAR(64) NOT NULL UNIQUE,
        quote_id BIGINT NULL REFERENCES bill_quotes(id),
        customer_id BIGINT NOT NULL REFERENCES accounts(id),
        payer_wallet_id BIGINT NOT NULL REFERENCES wallets(id),
        agent_id BIGINT NULL REFERENCES accounts(id),
        biller_id BIGINT NOT NULL REFERENCES billers(id),
        subscriber_identifier VARCHAR(100) NOT NULL,
        principal_amount DECIMAL(19,2) NOT NULL,
        service_fee DECIMAL(19,2) NOT NULL,
        total_amount DECIMAL(19,2) NOT NULL,
        commission_amount DECIMAL(19,2) NOT NULL DEFAULT '0.00',
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        state VARCHAR(20) NOT NULL,
        biller_reference VARCHAR(100) NULL,
        failure_reason VARCHAR(255) NULL,
        cairo_business_date DATE NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        finalized_at TIMESTAMPTZ NULL,
        CONSTRAINT chk_payment_state CHECK (state IN (
          'INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED',
          'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED'
        ))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS payment_transitions (
        id BIGSERIAL PRIMARY KEY,
        payment_id BIGINT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        from_state VARCHAR(20) NULL,
        to_state VARCHAR(20) NOT NULL,
        trigger_source VARCHAR(100) NOT NULL,
        actor_id VARCHAR(64) NULL,
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS idempotency_keys (
        id BIGSERIAL PRIMARY KEY,
        actor_id BIGINT NOT NULL REFERENCES accounts(id),
        endpoint VARCHAR(100) NOT NULL,
        idem_key VARCHAR(128) NOT NULL,
        request_hash VARCHAR(128) NOT NULL,
        status VARCHAR(20) NOT NULL,
        response_code INT NULL,
        response_body TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        CONSTRAINT chk_idempotency_status CHECK (status IN ('IN_PROGRESS', 'IN_FLIGHT', 'COMPLETED', 'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED', 'FUNDS_HELD')),
        CONSTRAINT uq_idempotency_scope UNIQUE (actor_id, endpoint, idem_key)
      )
    `);

    // Main's already-created idempotency_keys has no created_at column.
    await queryRunner.query(`
      ALTER TABLE idempotency_keys
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    `);

    // Existing main tables only allow IN_PROGRESS/COMPLETED; widen for payment states.
    await queryRunner.query(`ALTER TABLE idempotency_keys DROP CONSTRAINT IF EXISTS chk_idempotency_status`);
    await queryRunner.query(`ALTER TABLE idempotency_keys
      ADD CONSTRAINT chk_idempotency_status CHECK (status IN ('IN_PROGRESS', 'IN_FLIGHT', 'COMPLETED', 'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED', 'FUNDS_HELD'))`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS requery_schedules (
        id BIGSERIAL PRIMARY KEY,
        payment_id BIGINT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        attempt_number INT NOT NULL,
        scheduled_at TIMESTAMPTZ NOT NULL,
        status VARCHAR(20) NOT NULL,
        executed_at TIMESTAMPTZ NULL,
        CONSTRAINT chk_requery_attempt CHECK (attempt_number IN (1, 2, 3))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS biller_callbacks (
        id BIGSERIAL PRIMARY KEY,
        payment_ref VARCHAR(64) NOT NULL UNIQUE REFERENCES payments(payment_ref),
        biller_code VARCHAR(30) NOT NULL,
        callback_status VARCHAR(20) NOT NULL,
        signature_valid BOOLEAN NOT NULL,
        raw_payload TEXT NULL,
        received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGSERIAL PRIMARY KEY,
        actor_id BIGINT NULL REFERENCES accounts(id),
        actor_type VARCHAR(20) NOT NULL,
        action VARCHAR(100) NOT NULL,
        target_table VARCHAR(50) NOT NULL,
        target_id VARCHAR(64) NOT NULL,
        reference_code VARCHAR(100) NULL,
        trigger_source VARCHAR(100) NULL,
        reason TEXT NULL,
        before_json TEXT NULL,
        after_json TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_audit_actor_type CHECK (
          actor_type IN ('CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'FINANCE_ANALYST', 'AUDITOR', 'SYSTEM')
        )
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ledger_entries (
        id BIGSERIAL PRIMARY KEY,
        wallet_id BIGINT NOT NULL REFERENCES wallets(id),
        payment_id BIGINT NULL REFERENCES payments(id),
        entry_type VARCHAR(20) NOT NULL,
        bucket VARCHAR(10) NOT NULL,
        amount DECIMAL(19, 2) NOT NULL,
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        reference_code VARCHAR(100) NOT NULL,
        idempotency_key VARCHAR(128) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_ledger_amount_nonzero CHECK (amount <> 0),
        CONSTRAINT chk_ledger_currency CHECK (currency = 'EGP'),
        CONSTRAINT chk_ledger_entry_type CHECK (entry_type IN ('TOP_UP', 'HOLD', 'RELEASE', 'CAPTURE', 'COMMISSION')),
        CONSTRAINT chk_ledger_bucket CHECK (bucket IN ('AVAILABLE', 'HELD')),
        CONSTRAINT chk_ledger_sign_matrix CHECK (
          (entry_type = 'TOP_UP' AND bucket = 'AVAILABLE') OR
          (entry_type = 'HOLD' AND ((bucket = 'AVAILABLE' AND amount < 0) OR (bucket = 'HELD' AND amount > 0))) OR
          (entry_type = 'RELEASE' AND ((bucket = 'HELD' AND amount < 0) OR (bucket = 'AVAILABLE' AND amount > 0))) OR
          (entry_type = 'CAPTURE' AND bucket = 'HELD' AND amount < 0) OR
          (entry_type = 'COMMISSION' AND bucket = 'AVAILABLE' AND amount > 0)
        ),
        CONSTRAINT uq_ledger_idempotency_wallet_bucket UNIQUE (idempotency_key, wallet_id, bucket)
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_ref_type_wallet_bucket
        ON ledger_entries (reference_code, entry_type, wallet_id, bucket)
        WHERE reference_code IS NOT NULL
    `);

    // Main's already-created ledger_entries has no payment_id column.
    await queryRunner.query(`
      ALTER TABLE ledger_entries
        ADD COLUMN IF NOT EXISTS payment_id BIGINT NULL REFERENCES payments(id)
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION paylink_forbid_audit_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION '% is append-only; % is forbidden', TG_TABLE_NAME, TG_OP
          USING ERRCODE = 'integrity_constraint_violation';
      END;
      $$ LANGUAGE plpgsql
    `);

    for (const table of ['ledger_entries', 'audit_logs']) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS ${table}_append_only_update ON ${table}`);
      await queryRunner.query(`DROP TRIGGER IF EXISTS ${table}_append_only_delete ON ${table}`);
      await queryRunner.query(`
        CREATE TRIGGER ${table}_append_only_update
        BEFORE UPDATE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION paylink_forbid_audit_mutation()
      `);
      await queryRunner.query(`
        CREATE TRIGGER ${table}_append_only_delete
        BEFORE DELETE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION paylink_forbid_audit_mutation()
      `);
    }

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_payments_customer_day
        ON payments (customer_id, cairo_business_date, state)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_payments_customer_created
        ON payments (customer_id, created_at)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_wallet_bucket
        ON ledger_entries (wallet_id, bucket)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_requery_pending
        ON requery_schedules (status, scheduled_at)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_target
        ON audit_logs (target_table, target_id)
    `);

    await queryRunner.query(`
      INSERT INTO wallets (account_id)
      SELECT id FROM accounts WHERE mobile_number = '00000000000'
      ON CONFLICT (account_id) DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['ledger_entries', 'audit_logs']) {
      await queryRunner.query(`DROP TRIGGER IF EXISTS ${table}_append_only_update ON ${table}`);
      await queryRunner.query(`DROP TRIGGER IF EXISTS ${table}_append_only_delete ON ${table}`);
    }
    await queryRunner.query(`DROP TABLE IF EXISTS biller_callbacks`);
    await queryRunner.query(`DROP TABLE IF EXISTS requery_schedules`);
    await queryRunner.query(`DROP TABLE IF EXISTS payment_transitions`);
    await queryRunner.query(`DROP TABLE IF EXISTS payments`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS paylink_forbid_audit_mutation()`);
  }
}
