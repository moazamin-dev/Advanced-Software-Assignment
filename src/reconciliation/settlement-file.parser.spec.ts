import {
  mixedSettlementCsv,
  validSettlementCsv,
} from './testing/settlement.fixtures';
import { parseSettlementFile } from './settlement-file.parser';

describe('parseSettlementFile', () => {
  it('parses valid settlement lines into exact EGP amounts', () => {
    const parsed = parseSettlementFile(validSettlementCsv);

    expect(parsed.isValid).toBe(true);
    expect(parsed.errors).toEqual([]);
    expect(parsed.lines).toEqual([
      expect.objectContaining({
        lineNumber: 2,
        paylinkReference: 'PL-1',
        billerReference: 'NETCO-REF-1',
        amount: '100.00',
        amountPiasters: 10000,
        currency: 'EGP',
      }),
      expect.objectContaining({
        lineNumber: 3,
        paylinkReference: 'PL-2',
        amount: '50.50',
        amountPiasters: 5050,
      }),
    ]);
  });

  it('detects duplicate lines within a file', () => {
    const parsed = parseSettlementFile(mixedSettlementCsv);

    expect(parsed.duplicates).toEqual([
      expect.objectContaining({
        firstLineNumber: 4,
        line: expect.objectContaining({
          lineNumber: 5,
          paylinkReference: 'PL-3',
        }),
      }),
    ]);
    expect(
      parsed.lines.filter((line) => line.paylinkReference === 'PL-3'),
    ).toHaveLength(1);
  });

  it('keeps valid lines and diagnostics when some lines are malformed', () => {
    const parsed = parseSettlementFile(mixedSettlementCsv);

    expect(parsed.isValid).toBe(false);
    expect(parsed.lines.map((line) => line.paylinkReference)).toEqual([
      'PL-1',
      'PL-2',
      'PL-3',
      'PL-7',
    ]);
    expect(parsed.malformed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          lineNumber: 6,
          reason: expect.stringContaining('amount'),
        }),
        expect.objectContaining({
          lineNumber: 7,
          reason: expect.stringContaining('currency'),
        }),
        expect.objectContaining({
          lineNumber: 8,
          reason: expect.stringContaining('columns'),
        }),
      ]),
    );
  });

  it('flags invalid files without throwing', () => {
    const empty = parseSettlementFile('');
    const badHeader = parseSettlementFile('not,the,right,header');

    expect(empty.isValid).toBe(false);
    expect(empty.errors).toContainEqual(expect.stringMatching(/empty/i));
    expect(badHeader.isValid).toBe(false);
    expect(badHeader.errors).toContainEqual(
      expect.stringMatching(/header/i),
    );
  });

  it('sanitizes malformed-line diagnostics', () => {
    const parsed = parseSettlementFile(mixedSettlementCsv);
    const malformed = parsed.malformed.find(
      (line) => line.lineNumber === 10,
    );

    expect(malformed).toBeDefined();
    expect(malformed?.raw).not.toContain('4111 1111 1111 1111');
    expect(malformed?.raw).not.toContain('super-secret');
    expect(malformed?.raw).toContain('[REDACTED_CARD]');
  });
});
