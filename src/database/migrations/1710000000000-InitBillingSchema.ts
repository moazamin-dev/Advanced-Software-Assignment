import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitBillingSchema1710000000000 implements MigrationInterface {
  name = 'InitBillingSchema1710000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS accounts (
        id BIGSERIAL PRIMARY KEY,
        mobile_number VARCHAR(20) NOT NULL UNIQUE,
        full_name VARCHAR(120) NOT NULL,
        role VARCHAR(20) NOT NULL,
        verification_level VARCHAR(10) NOT NULL,
        status VARCHAR(20) NOT NULL,
        blocked_until TIMESTAMP NULL,
        block_reason VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS billers (
        id BIGSERIAL PRIMARY KEY,
        code VARCHAR(30) NOT NULL UNIQUE,
        name VARCHAR(120) NOT NULL,
        biller_type VARCHAR(10) NOT NULL,
        fee_strategy_type VARCHAR(20) NOT NULL,
        fee_config_json TEXT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP NOT NULL DEFAULT now(),
        updated_at TIMESTAMP NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS biller_input_fields (
        id BIGSERIAL PRIMARY KEY,
        biller_id BIGINT NOT NULL REFERENCES billers(id) ON DELETE CASCADE,
        field_name VARCHAR(50) NOT NULL,
        label VARCHAR(120) NOT NULL,
        data_type VARCHAR(20) NOT NULL,
        is_required BOOLEAN NOT NULL DEFAULT true,
        validation_regex VARCHAR(255) NULL,
        display_order INT NOT NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS promotions (
        id BIGSERIAL PRIMARY KEY,
        biller_id BIGINT NOT NULL REFERENCES billers(id),
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_by BIGINT NOT NULL REFERENCES accounts(id),
        created_at TIMESTAMP NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS bill_quotes (
        id BIGSERIAL PRIMARY KEY,
        customer_id BIGINT NOT NULL REFERENCES accounts(id),
        biller_id BIGINT NOT NULL REFERENCES billers(id),
        subscriber_identifier VARCHAR(100) NOT NULL,
        bill_amount DECIMAL(19,2) NOT NULL,
        quoted_fee DECIMAL(19,2) NOT NULL,
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT now()
      )
    `);

    // Minimal seed accounts row for quote FK in dev/inquiry flows (TODO: replace with real auth/accounts).
    await queryRunner.query(`
      INSERT INTO accounts (mobile_number, full_name, role, verification_level, status)
      VALUES ('00000000000', 'System Placeholder', 'CUSTOMER', 'BASIC', 'ACTIVE')
      ON CONFLICT (mobile_number) DO NOTHING
    `);

    // Seed default billers/fields (idempotent).
    await queryRunner.query(`
      INSERT INTO billers (code, name, biller_type, fee_strategy_type, fee_config_json, is_active)
      VALUES
        ('ELECTROCO', 'ElectroCo', 'LIVE', 'FIXED', '{"fee":"2.50"}', true),
        ('AQUACO', 'AquaCo', 'LIVE', 'FIXED', '{"fee":"2.50"}', true),
        ('TOPUPNET', 'TopUpNet', 'LIVE', 'PERCENTAGE', '{"rate":"0.015","minimumFee":"1.00"}', true),
        ('NETCO', 'NetCo', 'BATCH', 'TIERED', '{"tier1Fee":"2.00","tier2Fee":"4.00","threshold":"200.00"}', true)
      ON CONFLICT (code) DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO biller_input_fields (biller_id, field_name, label, data_type, is_required, validation_regex, display_order)
      SELECT b.id, f.field_name, f.label, f.data_type, f.is_required, f.validation_regex, f.display_order
      FROM billers b
      JOIN (VALUES
        ('ELECTROCO','subscriberNumber','Subscriber Number','string',true,'^[0-9]{8,16}$',1),
        ('AQUACO','accountNumber','Account Number','string',true,'^[0-9]{6,16}$',1),
        ('TOPUPNET','mobileNumber','Mobile Number','string',true,'^01[0-9]{9}$',1),
        ('NETCO','customerId','Customer ID','string',true,'^[A-Za-z0-9_-]{4,20}$',1)
      ) AS f(code, field_name, label, data_type, is_required, validation_regex, display_order)
        ON f.code = b.code
      WHERE NOT EXISTS (
        SELECT 1 FROM biller_input_fields x WHERE x.biller_id = b.id AND x.field_name = f.field_name
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS bill_quotes`);
    await queryRunner.query(`DROP TABLE IF EXISTS promotions`);
    await queryRunner.query(`DROP TABLE IF EXISTS biller_input_fields`);
    await queryRunner.query(`DROP TABLE IF EXISTS billers`);
    await queryRunner.query(`DROP TABLE IF EXISTS accounts`);
  }
}
