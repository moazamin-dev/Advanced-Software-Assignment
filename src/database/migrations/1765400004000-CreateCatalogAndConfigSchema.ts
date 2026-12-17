import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateCatalogAndConfigSchema1765400004000 implements MigrationInterface {
  name = "CreateCatalogAndConfigSchema1765400004000";

  async up(queryRunner: QueryRunner): Promise<void> {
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
      );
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
      );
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
      );
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_biller_input_fields_service_order ON biller_input_fields (service_id, display_order);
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
      );
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_promotions_biller_active_dates ON promotions (biller_id, is_active, start_date, end_date);
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS system_configurations (
        config_key VARCHAR(100) PRIMARY KEY,
        config_value VARCHAR(255) NOT NULL,
        is_runtime_editable BOOLEAN NOT NULL DEFAULT TRUE,
        updated_by BIGINT NULL REFERENCES accounts(id),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await queryRunner.query(`
      INSERT INTO system_configurations (config_key, config_value, is_runtime_editable) VALUES
      ('fees.electricity.fixed', '2.50', TRUE),
      ('fees.water.fixed', '2.50', TRUE),
      ('fees.mobile_topup.rate_percent', '1.5', TRUE),
      ('fees.mobile_topup.min_fee', '1.00', TRUE),
      ('fees.internet.tier_threshold', '200.00', TRUE),
      ('fees.internet.tier_below_or_equal_fee', '2.00', TRUE),
      ('fees.internet.tier_above_fee', '4.00', TRUE),
      ('limits.single_payment.min', '5.00', TRUE),
      ('limits.single_payment.max', '10000.00', TRUE),
      ('limits.daily_payment.basic', '5000.00', TRUE),
      ('limits.daily_payment.verified', '30000.00', TRUE),
      ('limits.daily_topup.basic', '30000.00', TRUE),
      ('limits.daily_topup.verified', '100000.00', TRUE)
      ON CONFLICT (config_key) DO NOTHING;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS system_configurations;`);
    await queryRunner.query(`DROP TABLE IF EXISTS promotions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS biller_input_fields;`);
    await queryRunner.query(`DROP TABLE IF EXISTS biller_services;`);
    await queryRunner.query(`DROP TABLE IF EXISTS billers CASCADE;`);
  }
}
