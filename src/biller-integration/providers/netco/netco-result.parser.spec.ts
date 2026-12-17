import {
  netCoBatchEntries,
  netCoExpectedReferences,
  netCoResultCsv,
} from '../../testing/fixtures/netco.fixtures';
import { generateNetCoBatch } from './netco-csv.generator';
import { parseNetCoResultFile } from './netco-result.parser';

describe('NetCo CSV batch generation', () => {
  it('writes a header and escapes CSV fields', () => {
    const csv = generateNetCoBatch(netCoBatchEntries);
    const [header] = csv.split('\r\n');

    expect(header).toBe(
      'paylinkReference,quoteId,subscriberIdentifier,amountPiasters,currency,createdAt',
    );
    expect(csv).toContain('"SUB,790"');
    expect(csv).toContain('25050');
  });
});

describe('NetCo result file parsing', () => {
  const report = parseNetCoResultFile(netCoResultCsv, netCoExpectedReferences);

  it('resolves paid and refused lines', () => {
    expect(report.paid.map((line) => line.paylinkReference)).toEqual([
      'PL-1',
    ]);
    expect(report.refused.map((line) => line.paylinkReference)).toEqual([
      'PL-2',
    ]);
    expect(report.paid[0].amountPiasters).toBe(10000);
  });

  it('reports duplicate lines and leaves the reference unresolved', () => {
    expect(report.duplicates).toHaveLength(1);
    expect(report.duplicates[0]).toMatchObject({
      firstLineNumber: 4,
      line: { lineNumber: 5, paylinkReference: 'PL-3' },
    });
    expect(report.paid.map((line) => line.paylinkReference)).not.toContain(
      'PL-3',
    );
    expect(report.unresolved).toContainEqual({
      paylinkReference: 'PL-3',
      reason: 'DUPLICATE_LINE',
    });
  });

  it('reports missing expected lines as unresolved without auto-refund', () => {
    expect(report.unresolved).toContainEqual({
      paylinkReference: 'PL-4',
      reason: 'MISSING_IN_RESULT',
    });
    expect(report.refused.map((line) => line.paylinkReference)).not.toContain(
      'PL-4',
    );
  });

  it('reports unknown lines without resolving them', () => {
    expect(report.unknown.map((line) => line.paylinkReference)).toEqual([
      'PL-X',
    ]);
  });

  it('reports malformed lines and marks the reference unresolved', () => {
    expect(report.malformed).toHaveLength(1);
    expect(report.malformed[0]).toMatchObject({
      lineNumber: 7,
      reason: expect.stringContaining('invalid status'),
    });
    expect(report.unresolved).toContainEqual({
      paylinkReference: 'PL-5',
      reason: 'MALFORMED_LINE',
    });
  });
});
