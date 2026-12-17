import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCoreSchema1765400001000 implements MigrationInterface {
  name = 'CreateCoreSchema1765400001000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS accounts (
        id BIGSERIAL PRIMARY KEY,
        mobile_number VARCHAR(20) NOT NULL UNIQUE,
        full_name VARCHAR(120) NOT NULL,
        role VARCHAR(20) NOT NULL,
        verification_level VARCHAR(10) NOT NULL,
        status VARCHAR(20) NOT NULL,
        blocked_until TIMESTAMPTZ NULL,
        block_reason VARCHAR(255) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_accounts_role CHECK (role IN ('CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'FINANCE_ANALYST', 'AUDITOR')),
        CONSTRAINT chk_accounts_verification_level CHECK (verification_level IN ('BASIC', 'VERIFIED')),
        CONSTRAINT chk_accounts_status CHECK (status IN ('ACTIVE', 'BLOCKED', 'VELOCITY_BLOCKED'))
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS wallets (
        id BIGSERIAL PRIMARY KEY,
        account_id BIGINT NOT NULL UNIQUE REFERENCES accounts(id),
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_wallets_currency CHECK (currency = 'EGP')
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS ledger_entries (
        id BIGSERIAL PRIMARY KEY,
        wallet_id BIGINT NOT NULL REFERENCES wallets(id),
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
      );
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_ledger_ref_type_wallet_bucket
        ON ledger_entries (reference_code, entry_type, wallet_id, bucket)
        WHERE reference_code IS NOT NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_wallet_history
        ON ledger_entries (wallet_id, created_at DESC, id DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_wallet_topup_day
        ON ledger_entries (wallet_id, entry_type, created_at)
        WHERE entry_type = 'TOP_UP' AND amount > 0;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_ledger_reference_code
        ON ledger_entries (reference_code);
    `);

    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION reject_append_only_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION '% is append-only: % is forbidden', TG_TABLE_NAME, TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_ledger_entries_append_only ON ledger_entries;
      CREATE TRIGGER trg_ledger_entries_append_only
      BEFORE UPDATE OR DELETE ON ledger_entries
      FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_ledger_entries_append_only ON ledger_entries;`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS reject_append_only_mutation();`);
    await queryRunner.query(`DROP TABLE IF EXISTS ledger_entries CASCADE;`);
    await queryRunner.query(`DROP TABLE IF EXISTS wallets CASCADE;`);
    await queryRunner.query(`DROP TABLE IF EXISTS accounts CASCADE;`);
  }
}
