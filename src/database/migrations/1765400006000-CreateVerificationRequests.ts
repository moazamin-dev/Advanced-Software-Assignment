import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVerificationRequests1765400006000 implements MigrationInterface {
  name = 'CreateVerificationRequests1765400006000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS verification_requests (
        id BIGSERIAL PRIMARY KEY,
        account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        note TEXT NULL,
        requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        decided_by BIGINT NULL REFERENCES accounts(id),
        decided_at TIMESTAMPTZ NULL,
        decision_reason VARCHAR(255) NULL,
        CONSTRAINT chk_verification_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED'))
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_verification_requests_account ON verification_requests (account_id, requested_at DESC)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON verification_requests (status)`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_verification_requests_pending ON verification_requests (account_id) WHERE status = 'PENDING'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS verification_requests`);
  }
}
