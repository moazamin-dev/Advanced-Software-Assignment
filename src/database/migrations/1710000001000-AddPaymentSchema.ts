import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Additive #28 schema. Existing billing tables are untouched.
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
        created_at TIMESTAMP NOT NULL DEFAULT now()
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
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        finalized_at TIMESTAMP NULL,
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
        occurred_at TIMESTAMP NOT NULL DEFAULT now()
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
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        expires_at TIMESTAMP NOT NULL,
        CONSTRAINT uq_idempotency_scope UNIQUE (actor_id, endpoint, idem_key)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS requery_schedules (
        id BIGSERIAL PRIMARY KEY,
        payment_id BIGINT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        attempt_number INT NOT NULL,
        scheduled_at TIMESTAMP NOT NULL,
        status VARCHAR(20) NOT NULL,
        executed_at TIMESTAMP NULL,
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
        received_at TIMESTAMP NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGSERIAL PRIMARY KEY,
        actor_id VARCHAR(64) NULL,
        actor_type VARCHAR(20) NOT NULL,
        action VARCHAR(100) NOT NULL,
        target_table VARCHAR(50) NOT NULL,
        target_id VARCHAR(64) NOT NULL,
        reason TEXT NULL,
        before_json TEXT NULL,
        after_json TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ledger_entries (
        id BIGSERIAL PRIMARY KEY,
        wallet_id BIGINT NOT NULL REFERENCES wallets(id),
        payment_id BIGINT NULL REFERENCES payments(id),
        entry_type VARCHAR(20) NOT NULL,
        bucket VARCHAR(10) NOT NULL,
        amount DECIMAL(19,2) NOT NULL,
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        reference_code VARCHAR(100) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT chk_ledger_bucket CHECK (bucket IN ('AVAILABLE', 'HELD'))
      )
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
    await queryRunner.query(`DROP TABLE IF EXISTS ledger_entries`);
    await queryRunner.query(`DROP TABLE IF EXISTS audit_logs`);
    await queryRunner.query(`DROP TABLE IF EXISTS biller_callbacks`);
    await queryRunner.query(`DROP TABLE IF EXISTS requery_schedules`);
    await queryRunner.query(`DROP TABLE IF EXISTS idempotency_keys`);
    await queryRunner.query(`DROP TABLE IF EXISTS payment_transitions`);
    await queryRunner.query(`DROP TABLE IF EXISTS payments`);
    await queryRunner.query(`DROP TABLE IF EXISTS wallets`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS paylink_forbid_audit_mutation()`);
  }
}
