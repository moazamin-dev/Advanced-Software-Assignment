import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuthAndIdempotency1765400003000 implements MigrationInterface {
  name = 'CreateAuthAndIdempotency1765400003000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS otp_challenges (
        id BIGSERIAL PRIMARY KEY,
        mobile_number VARCHAR(20) NOT NULL,
        account_id BIGINT NULL REFERENCES accounts(id),
        purpose VARCHAR(30) NOT NULL,
        code_hash VARCHAR(255) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        attempt_count INT NOT NULL DEFAULT 0,
        consumed_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_otp_mobile_purpose_created
        ON otp_challenges (mobile_number, purpose, created_at DESC);
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS auth_credentials (
        account_id BIGINT PRIMARY KEY REFERENCES accounts(id),
        password_hash VARCHAR(255) NOT NULL,
        hash_algorithm VARCHAR(30) NOT NULL,
        password_updated_at TIMESTAMPTZ NOT NULL,
        failed_login_attempts INT NOT NULL DEFAULT 0,
        locked_until TIMESTAMPTZ NULL,
        last_login_at TIMESTAMPTZ NULL,
        token_version INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id BIGSERIAL PRIMARY KEY,
        account_id BIGINT NOT NULL REFERENCES accounts(id),
        token_hash VARCHAR(255) NOT NULL UNIQUE,
        family_id VARCHAR(64) NOT NULL,
        issued_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ NULL,
        replaced_by_id BIGINT NULL REFERENCES refresh_tokens(id)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens (family_id);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_refresh_tokens_account ON refresh_tokens (account_id);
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
        expires_at TIMESTAMPTZ NOT NULL,
        CONSTRAINT chk_idempotency_status CHECK (status IN ('IN_PROGRESS', 'COMPLETED')),
        CONSTRAINT uq_idempotency_actor_endpoint_key UNIQUE (actor_id, endpoint, idem_key)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_idempotency_expires_at ON idempotency_keys (expires_at);
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS idempotency_keys;`);
    await queryRunner.query(`DROP TABLE IF EXISTS refresh_tokens;`);
    await queryRunner.query(`DROP TABLE IF EXISTS auth_credentials;`);
    await queryRunner.query(`DROP TABLE IF EXISTS otp_challenges;`);
  }
}
