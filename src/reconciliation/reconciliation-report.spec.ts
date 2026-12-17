import { ReconciliationDiscrepancy } from './reconciliation-discrepancy.repository';
import {
  buildReconciliationReport,
} from './reconciliation-report';
import { SettlementMatchingResult } from './reconciliation.matching.service';

const GENERATED_AT = new Date('2026-12-17T23:00:00.000Z');

function discrepancy(
  overrides: Partial<ReconciliationDiscrepancy> = {},
): ReconciliationDiscrepancy {
  return {
    id: 'discrepancy-1',
    settlementFileId: 'file-1',
    billerCode: 'ELECTROCO',
    businessDate: '2026-12-17',
    paylinkReference: 'PL-1',
    reason: 'AMOUNT_MISMATCH',
    paylinkAmount: '100.00',
    billerAmount: '99.99',
    currency: 'EGP',
    resolved: false,
    createdAt: GENERATED_AT,
    ...overrides,
  };
}

function result(
  overrides: Partial<SettlementMatchingResult> = {},
): SettlementMatchingResult {
  return {
    billerCode: 'ELECTROCO',
    businessDate: '2026-12-17',
    settlementFileId: 'file-1',
    fileStatus: 'RECEIVED',
    matched: [],
    matchedCount: 0,
    matchedTotal: '0.00',
    matchedTotalPiasters: 0,
    discrepancies: [],
    ...overrides,
  };
}

describe('buildReconciliationReport', () => {
  it('produces per-biller summaries with counts, totals, and unresolved items', () => {
    const report = buildReconciliationReport({
      businessDate: '2026-12-17',
      generatedAt: GENERATED_AT,
      results: [
        result({
          matchedCount: 2,
          matchedTotal: '150.50',
          matchedTotalPiasters: 15050,
          discrepancies: [
            discrepancy(),
            discrepancy({
              id: 'discrepancy-2',
              reason: 'DUPLICATE_LINE',
              paylinkReference: 'PL-2',
            }),
            discrepancy({
              id: 'discrepancy-3',
              reason: 'MISSING_IN_PAYLINK',
              paylinkReference: 'PL-X',
            }),
          ],
        }),
        result({
          billerCode: 'AQUACO',
          settlementFileId: 'file-2',
          fileStatus: 'INVALID',
        }),
        result({
          billerCode: 'NETCO',
          settlementFileId: undefined,
          fileStatus: 'MISSING',
          discrepancies: [
            discrepancy({
              id: 'discrepancy-4',
              billerCode: 'NETCO',
              reason: 'MISSING_IN_FILE',
              paylinkReference: 'PL-3',
            }),
          ],
        }),
      ],
    });

    expect(report.businessDate).toBe('2026-12-17');
    expect(report.generatedAt).toEqual(GENERATED_AT);
    expect(report.summaries).toHaveLength(3);

    expect(report.summaries[0]).toMatchObject({
      billerCode: 'ELECTROCO',
      fileStatus: 'RECEIVED',
      matchedCount: 2,
      matchedTotal: '150.50',
      matchedTotalPiasters: 15050,
      discrepancyCount: 3,
      mismatchCount: 1,
      duplicateCount: 1,
      missingInPaylinkCount: 1,
      missingInFileCount: 0,
      unresolvedCount: 3,
    });

    expect(report.summaries[1]).toMatchObject({
      billerCode: 'AQUACO',
      fileStatus: 'INVALID',
      matchedCount: 0,
      discrepancyCount: 0,
    });

    expect(report.summaries[2]).toMatchObject({
      billerCode: 'NETCO',
      fileStatus: 'MISSING',
      missingInFileCount: 1,
      unresolvedCount: 1,
    });
  });

  it('totals multiple results for the same biller', () => {
    const report = buildReconciliationReport({
      businessDate: '2026-12-17',
      generatedAt: GENERATED_AT,
      results: [
        result({ matchedCount: 1, matchedTotal: '10.00', matchedTotalPiasters: 1000 }),
        result({
          matchedCount: 2,
          matchedTotal: '20.50',
          matchedTotalPiasters: 2050,
          discrepancies: [discrepancy({ id: 'discrepancy-5' })],
        }),
      ],
    });

    expect(report.summaries).toHaveLength(1);
    expect(report.summaries[0]).toMatchObject({
      billerCode: 'ELECTROCO',
      matchedCount: 3,
      matchedTotal: '30.50',
      matchedTotalPiasters: 3050,
      discrepancyCount: 1,
    });
  });
});
