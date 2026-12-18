import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddNotificationsAndReconciliation1765400005000 implements MigrationInterface {
  name = 'AddNotificationsAndReconciliation1765400005000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id BIGSERIAL PRIMARY KEY,
        payment_id BIGINT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
        payment_ref VARCHAR(64) NOT NULL,
        recipient_type VARCHAR(20) NOT NULL,
        recipient_account_id BIGINT NULL REFERENCES accounts(id),
        channel VARCHAR(10) NOT NULL,
        kind VARCHAR(20) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        attempt_count INT NOT NULL DEFAULT 0,
        max_attempts INT NOT NULL DEFAULT 4,
        next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_error TEXT NULL,
        payload_json TEXT NULL,
        dedupe_key VARCHAR(200) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        sent_at TIMESTAMPTZ NULL,
        CONSTRAINT chk_notifications_recipient_type CHECK (recipient_type IN ('CUSTOMER', 'AGENT')),
        CONSTRAINT chk_notifications_channel CHECK (channel IN ('SMS', 'PUSH')),
        CONSTRAINT chk_notifications_kind CHECK (kind IN ('COMPLETED', 'FAILED')),
        CONSTRAINT chk_notifications_status CHECK (status IN ('PENDING', 'SENT', 'UNDELIVERED')),
        CONSTRAINT uq_notifications_dedupe_key UNIQUE (dedupe_key)
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_notifications_due ON notifications (status, next_attempt_at)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_notifications_payment ON notifications (payment_id, created_at)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS settlement_files (
        id BIGSERIAL PRIMARY KEY,
        biller_id BIGINT NULL REFERENCES billers(id),
        biller_code VARCHAR(30) NOT NULL,
        file_hash VARCHAR(128) NOT NULL,
        business_date DATE NULL,
        status VARCHAR(20) NOT NULL,
        raw_payload TEXT NULL,
        received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processed_at TIMESTAMPTZ NULL,
        duplicate BOOLEAN NOT NULL DEFAULT FALSE,
        result_summary_json TEXT NULL,
        CONSTRAINT chk_settlement_files_status CHECK (status IN ('RECEIVED', 'PROCESSED', 'INVALID', 'DUPLICATE')),
        CONSTRAINT uq_settlement_files_hash UNIQUE (file_hash)
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_settlement_files_biller_date ON settlement_files (biller_code, business_date)`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS reconciliation_discrepancies (
        id BIGSERIAL PRIMARY KEY,
        settlement_file_id BIGINT NULL REFERENCES settlement_files(id) ON DELETE SET NULL,
        payment_ref VARCHAR(64) NULL,
        biller_code VARCHAR(30) NOT NULL,
        biller_reference VARCHAR(100) NULL,
        reason VARCHAR(100) NOT NULL,
        details_json TEXT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_reconciliation_discrepancies_status CHECK (status IN ('OPEN', 'RESOLVED'))
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_recon_discrepancies_payment_ref ON reconciliation_discrepancies (payment_ref)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_recon_discrepancies_biller ON reconciliation_discrepancies (biller_code, created_at)`);

    await queryRunner.query(`
      ALTER TABLE requery_schedules
        ADD COLUMN IF NOT EXISTS last_error TEXT NULL,
        ADD COLUMN IF NOT EXISTS result_outcome VARCHAR(20) NULL
    `);

    await queryRunner.query(`
      ALTER TABLE biller_callbacks
        ADD COLUMN IF NOT EXISTS payload_hash VARCHAR(128) NULL,
        ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ NULL,
        ADD COLUMN IF NOT EXISTS processing_result VARCHAR(40) NULL
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_biller_callbacks_lookup ON biller_callbacks (biller_code, received_at)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS reconciliation_discrepancies`);
    await queryRunner.query(`DROP TABLE IF EXISTS settlement_files`);
    await queryRunner.query(`DROP TABLE IF EXISTS notifications`);
    await queryRunner.query(`ALTER TABLE requery_schedules DROP COLUMN IF EXISTS result_outcome`);
    await queryRunner.query(`ALTER TABLE requery_schedules DROP COLUMN IF EXISTS last_error`);
    await queryRunner.query(`ALTER TABLE biller_callbacks DROP COLUMN IF EXISTS processing_result`);
    await queryRunner.query(`ALTER TABLE biller_callbacks DROP COLUMN IF EXISTS processed_at`);
    await queryRunner.query(`ALTER TABLE biller_callbacks DROP COLUMN IF EXISTS payload_hash`);
  }
}
