import { DataSource } from 'typeorm';
import { ReportsService } from './reports.service';

function row(overrides: Record<string, string>): Record<string, string> {
  return {
    billerId: '1',
    billerCode: 'ELECTROCO',
    billerName: 'ElectroCo',
    completedCount: '0',
    completedPrincipal: '0.00',
    grossFees: '0.00',
    commissionsPaid: '0.00',
    failedCount: '0',
    rejectedCount: '0',
    unknownCount: '0',
    ...overrides,
  };
}

describe('ReportsService (FR-28)', () => {
  function make(rows: Array<Record<string, string>>) {
    const query = jest.fn(async () => rows);
    const service = new ReportsService({ query } as unknown as DataSource);
    return { service, query };
  }

  it('computes gross fees, commissions, net fees and strictly-Failed counts per biller', async () => {
    const { service, query } = make([
      row({ billerId: '1', billerCode: 'ELECTROCO', billerName: 'ElectroCo', completedCount: '2', completedPrincipal: '300.00', grossFees: '5.00', commissionsPaid: '1.00', failedCount: '1', rejectedCount: '2', unknownCount: '1' }),
      row({ billerId: '2', billerCode: 'TOPUPNET', billerName: 'TopUpNet', completedCount: '1', completedPrincipal: '150.50', grossFees: '2.26', commissionsPaid: '0.90', failedCount: '1' }),
    ]);

    const report = await service.dailyTotals('2026-12-20');

    expect(report.date).toBe('2026-12-20');
    expect(report.timezone).toBe('Africa/Cairo');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("p.finalized_at AT TIME ZONE 'Africa/Cairo'"),
      ['2026-12-20'],
    );
    expect(report.billers.map((b) => b.netFees)).toEqual(['4.00', '1.36']);
    expect(report.totals).toEqual({
      completedCount: 3,
      completedPrincipal: '450.50',
      grossFees: '7.26',
      commissionsPaid: '1.90',
      netFees: '5.36',
      failedCount: 2,
      rejectedCount: 2,
      unknownCount: 1,
    });
  });

  it('returns zero totals for a day without activity', async () => {
    const { service } = make([]);

    const report = await service.dailyTotals('2026-12-21');

    expect(report.billers).toEqual([]);
    expect(report.totals).toEqual({
      completedCount: 0,
      completedPrincipal: '0.00',
      grossFees: '0.00',
      commissionsPaid: '0.00',
      netFees: '0.00',
      failedCount: 0,
      rejectedCount: 0,
      unknownCount: 0,
    });
  });

  it('rejects an invalid date format', async () => {
    const { service } = make([]);
    await expect(service.dailyTotals('20-12-2026')).rejects.toThrow('Invalid date format');
  });
});
