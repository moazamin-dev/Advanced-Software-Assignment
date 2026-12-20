import { parseCsv } from '../../shared/csv/csv.codec';
import {
  NetCoDuplicateLine,
  NetCoMalformedLine,
  NetCoResultLine,
  NetCoResultReport,
  NetCoUnresolvedReference,
} from './netco.contract';

const RESULT_HEADER = [
  'paylinkreference',
  'status',
  'billerreference',
  'amountpiasters',
];

/**
 * Parses a NetCo result file against the references uploaded in the batch.
 * The report is advisory only: missing, malformed, or duplicated references
 * are left unresolved for a human/reconciliation decision, never refunded.
 */
export function parseNetCoResultFile(
  csv: string,
  expectedPaylinkReferences: readonly string[],
): NetCoResultReport {
  const rows = parseCsv(csv);
  const expected = new Set(expectedPaylinkReferences);
  const malformed: NetCoMalformedLine[] = [];
  const malformedReferences = new Set<string>();
  const linesByReference = new Map<string, NetCoResultLine[]>();
  const duplicates: NetCoDuplicateLine[] = [];
  const unknown: NetCoResultLine[] = [];

  const firstRow = rows[0];
  const startIndex = firstRow && isResultHeader(firstRow) ? 1 : 0;

  for (let index = startIndex; index < rows.length; index += 1) {
    const fields = rows[index];
    const lineNumber = index + 1;
    const raw = fields.join(',');

    if (fields.every((field) => field.trim() === '')) {
      continue;
    }

    const paylinkReference = (fields[0] ?? '').trim();
    const statusRaw = (fields[1] ?? '').trim();
    const status = normalizeResultStatus(statusRaw);
    const billerReference = (fields[2] ?? '').trim() || undefined;
    const amountRaw = (fields[3] ?? '').trim();

    if (!paylinkReference) {
      malformed.push({
        lineNumber,
        raw,
        reason: 'missing paylinkReference',
      });
      continue;
    }

    if (!status) {
      malformed.push({
        lineNumber,
        raw,
        reason: `invalid status "${statusRaw}"`,
      });
      malformedReferences.add(paylinkReference);
      continue;
    }

    let amountPiasters: number | undefined;
    if (amountRaw !== '') {
      if (!/^\d+$/.test(amountRaw)) {
        malformed.push({
          lineNumber,
          raw,
          reason: 'invalid amountPiasters',
        });
        malformedReferences.add(paylinkReference);
        continue;
      }

      amountPiasters = Number(amountRaw);
      if (!Number.isSafeInteger(amountPiasters)) {
        malformed.push({
          lineNumber,
          raw,
          reason: 'amountPiasters is too large',
        });
        malformedReferences.add(paylinkReference);
        continue;
      }
    }

    const line: NetCoResultLine = {
      lineNumber,
      paylinkReference,
      status,
      billerReference,
      amountPiasters,
      raw,
    };

    const existing = linesByReference.get(paylinkReference) ?? [];
    if (existing.length > 0) {
      duplicates.push({
        line,
        firstLineNumber: existing[0].lineNumber,
      });
    }
    existing.push(line);
    linesByReference.set(paylinkReference, existing);

    if (!expected.has(paylinkReference)) {
      unknown.push(line);
    }
  }

  const paid: NetCoResultLine[] = [];
  const refused: NetCoResultLine[] = [];
  const unresolved: NetCoUnresolvedReference[] = [];

  for (const paylinkReference of expectedPaylinkReferences) {
    const lines = linesByReference.get(paylinkReference) ?? [];

    if (lines.length > 1) {
      unresolved.push({ paylinkReference, reason: 'DUPLICATE_LINE' });
      continue;
    }

    if (lines.length === 0) {
      unresolved.push({
        paylinkReference,
        reason: malformedReferences.has(paylinkReference)
          ? 'MALFORMED_LINE'
          : 'MISSING_IN_RESULT',
      });
      continue;
    }

    const [line] = lines;
    if (line.status === 'PAID') {
      paid.push(line);
    } else {
      refused.push(line);
    }
  }

  return { paid, refused, duplicates, unknown, malformed, unresolved };
}

function isResultHeader(row: readonly string[]): boolean {
  return (
    row.map((field) => field.trim().toLowerCase()).join(',') ===
    RESULT_HEADER.join(',')
  );
}

/**
 * Generic result-file statuses. NetCo uses PAID/REFUSED; other billers often
 * use SUCCESS/FAILED or CONFIRMED/DECLINED, which map to the same outcomes.
 */
function normalizeResultStatus(raw: string): 'PAID' | 'REFUSED' | null {
  switch (raw.trim().toUpperCase()) {
    case 'PAID':
    case 'SUCCESS':
    case 'CONFIRMED':
    case 'COMPLETED':
      return 'PAID';
    case 'REFUSED':
    case 'FAILED':
    case 'DECLINED':
    case 'REJECTED':
      return 'REFUSED';
    default:
      return null;
  }
}

/** Alias used by the generic batch importer (same canonical format). */
export const parseBatchResultFile = parseNetCoResultFile;
