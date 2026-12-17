import { QueryRunner } from 'typeorm';
import { AddPaymentSchema1710000001000 } from './1710000001000-AddPaymentSchema';

describe('AddPaymentSchema migration', () => {
  it('creates the #28 tables, composite idempotency key and append-only triggers', async () => {
    const queries: string[] = [];
    const queryRunner = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    await new AddPaymentSchema1710000001000().up(queryRunner);

    const sql = queries.join('\n');
    for (const table of [
      'wallets',
      'payments',
      'payment_transitions',
      'idempotency_keys',
      'requery_schedules',
      'biller_callbacks',
      'audit_logs',
      'ledger_entries',
    ]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(sql).toContain('CONSTRAINT uq_idempotency_scope UNIQUE (actor_id, endpoint, idem_key)');
    expect(sql).toContain('CREATE TRIGGER ledger_entries_append_only_update');
    expect(sql).toContain('CREATE TRIGGER ledger_entries_append_only_delete');
    expect(sql).toContain('CREATE TRIGGER audit_logs_append_only_update');
    expect(sql).toContain('CREATE TRIGGER audit_logs_append_only_delete');
    expect(sql).not.toContain('DROP TABLE');
    expect(sql).not.toMatch(/ALTER TABLE\s+wallets\s+ADD\s+COLUMN\s+\w*(balance|available|held)/i);
  });
});
