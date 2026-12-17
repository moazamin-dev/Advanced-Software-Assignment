import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Billing/catalog foundation (Issue #27) aligned with the canonical core/catalog schema.
 * Uses IF NOT EXISTS so it composes with later main migrations on fresh databases and
 * with databases that already ran the main core/catalog migrations.
 */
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
        blocked_until TIMESTAMPTZ NULL,
        block_reason VARCHAR(255) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_accounts_role CHECK (role IN ('CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'FINANCE_ANALYST', 'AUDITOR')),
        CONSTRAINT chk_accounts_verification_level CHECK (verification_level IN ('BASIC', 'VERIFIED')),
        CONSTRAINT chk_accounts_status CHECK (status IN ('ACTIVE', 'BLOCKED', 'VELOCITY_BLOCKED'))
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
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_billers_type CHECK (biller_type IN ('LIVE', 'BATCH')),
        CONSTRAINT chk_billers_fee_strategy CHECK (fee_strategy_type IN ('FIXED', 'PERCENT_MIN', 'TIERED'))
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS biller_services (
        id BIGSERIAL PRIMARY KEY,
        biller_id BIGINT NOT NULL REFERENCES billers(id) ON DELETE CASCADE,
        code VARCHAR(50) NOT NULL,
        name VARCHAR(120) NOT NULL,
        service_kind VARCHAR(30) NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_biller_services_kind CHECK (service_kind IN ('ELECTRICITY', 'WATER', 'MOBILE_TOPUP', 'INTERNET')),
        CONSTRAINT uq_biller_services_biller_code UNIQUE (biller_id, code)
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS biller_input_fields (
        id BIGSERIAL PRIMARY KEY,
        service_id BIGINT NOT NULL REFERENCES biller_services(id) ON DELETE CASCADE,
        field_name VARCHAR(50) NOT NULL,
        label VARCHAR(120) NOT NULL,
        data_type VARCHAR(20) NOT NULL,
        is_required BOOLEAN NOT NULL DEFAULT TRUE,
        validation_regex VARCHAR(255) NULL,
        display_order INT NOT NULL DEFAULT 0,
        CONSTRAINT chk_biller_input_fields_type CHECK (data_type IN ('TEXT', 'NUMBER', 'PHONE_EG', 'METER_NUMBER', 'ACCOUNT_NUMBER')),
        CONSTRAINT uq_biller_input_fields_service_name UNIQUE (service_id, field_name)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_biller_input_fields_service_order
        ON biller_input_fields (service_id, display_order)
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS promotions (
        id BIGSERIAL PRIMARY KEY,
        biller_id BIGINT NOT NULL REFERENCES billers(id),
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by BIGINT NOT NULL REFERENCES accounts(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_promotions_date_window CHECK (start_date <= end_date)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_promotions_biller_active_dates
        ON promotions (biller_id, is_active, start_date, end_date)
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
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    // Minimal seed accounts row for quote FKs in dev/inquiry flows (TODO(auth): replace with real auth/accounts).
    await queryRunner.query(`
      INSERT INTO accounts (mobile_number, full_name, role, verification_level, status)
      VALUES ('00000000000', 'System Placeholder', 'CUSTOMER', 'BASIC', 'ACTIVE')
      ON CONFLICT (mobile_number) DO NOTHING
    `);

    // Seed default billers/services/fields (idempotent, canonical enum values).
    await queryRunner.query(`
      INSERT INTO billers (code, name, biller_type, fee_strategy_type, fee_config_json, is_active)
      VALUES
        ('ELECTROCO', 'ElectroCo', 'LIVE', 'FIXED', '{"fee":"2.50"}', true),
        ('AQUACO', 'AquaCo', 'LIVE', 'FIXED', '{"fee":"2.50"}', true),
        ('TOPUPNET', 'TopUpNet', 'LIVE', 'PERCENT_MIN', '{"rate":"0.015","minimumFee":"1.00"}', true),
        ('NETCO', 'NetCo', 'BATCH', 'TIERED', '{"tier1Fee":"2.00","tier2Fee":"4.00","threshold":"200.00"}', true)
      ON CONFLICT (code) DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO biller_services (biller_id, code, name, service_kind, is_active)
      SELECT b.id, s.code, s.name, s.service_kind, true
      FROM billers b
      JOIN (VALUES
        ('ELECTROCO', 'ELECTRICITY', 'Electricity', 'ELECTRICITY'),
        ('AQUACO', 'WATER', 'Water', 'WATER'),
        ('TOPUPNET', 'MOBILE_TOPUP', 'Mobile Top-Up', 'MOBILE_TOPUP'),
        ('NETCO', 'INTERNET', 'Internet', 'INTERNET')
      ) AS s(biller_code, code, name, service_kind)
        ON s.biller_code = b.code
      ON CONFLICT (biller_id, code) DO NOTHING
    `);

    await queryRunner.query(`
      INSERT INTO biller_input_fields (service_id, field_name, label, data_type, is_required, validation_regex, display_order)
      SELECT sv.id, f.field_name, f.label, f.data_type, f.is_required, f.validation_regex, f.display_order
      FROM biller_services sv
      JOIN billers b ON b.id = sv.biller_id
      JOIN (VALUES
        ('ELECTROCO', 'subscriberNumber', 'Subscriber Number', 'ACCOUNT_NUMBER', true, '^[0-9]{8,16}$', 1),
        ('AQUACO', 'accountNumber', 'Account Number', 'ACCOUNT_NUMBER', true, '^[0-9]{6,16}$', 1),
        ('TOPUPNET', 'mobileNumber', 'Mobile Number', 'PHONE_EG', true, '^01[0-9]{9}$', 1),
        ('NETCO', 'customerId', 'Customer ID', 'TEXT', true, '^[A-Za-z0-9_-]{4,20}$', 1)
      ) AS f(biller_code, field_name, label, data_type, is_required, validation_regex, display_order)
        ON f.biller_code = b.code
      WHERE NOT EXISTS (
        SELECT 1 FROM biller_input_fields x
         WHERE x.service_id = sv.id AND x.field_name = f.field_name
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS bill_quotes`);
  }
}
