import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuditSchema1765400002000 implements MigrationInterface {
  name = 'CreateAuditSchema1765400002000';

  async up(queryRunner: QueryRunner): Promise<void> {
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
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_chronological ON audit_logs (created_at, id);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_reference_code ON audit_logs (reference_code, created_at)
        WHERE reference_code IS NOT NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON audit_logs (actor_id, created_at)
        WHERE actor_id IS NOT NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_audit_action_created ON audit_logs (action, created_at);
    `);

    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
      CREATE TRIGGER trg_audit_logs_append_only
      BEFORE UPDATE OR DELETE ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION reject_append_only_mutation();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;`);
    await queryRunner.query(`DROP TABLE IF EXISTS audit_logs;`);
  }
}
