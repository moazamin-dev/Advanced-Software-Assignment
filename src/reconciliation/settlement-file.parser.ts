import { parseCsv } from '../biller-integration/shared/csv/csv.codec';
import {
  fromMinorUnits,
  toMinorUnits,
} from '../biller-integration/shared/money/egp-minor-units';
import {
  SettlementDuplicateLine,
  SettlementLine,
  SettlementMalformedLine,
  SettlementParseResult,
} from './settlement.contract';

const EXPECTED_HEADER = [
  'paylinkreference',
  'billerreference',
  'amount',
  'currency',
];

const CARD_PATTERN = /\b\d(?:[ -]?\d){12,18}\b/g;
const SECRET_PATTERN =
  /\b(api[_-]?key|secret|token|authorization)\b\s*[:=]\s*\S+/gi;

/** Parses a settlement CSV without throwing; diagnostics are returned. */
export function parseSettlementFile(content: string): SettlementParseResult {
  if (!content || content.trim() === '') {
    return invalid(['Settlement file is empty']);
  }

  let rows: string[][];
  try {
    rows = parseCsv(content);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return invalid([`Malformed CSV: ${sanitizeDiagnostic(detail)}`]);
  }

  const header = rows[0];
  if (
    !header ||
    header.map((field) => field.trim().toLowerCase()).join(',') !==
      EXPECTED_HEADER.join(',')
  ) {
    return invalid(['Unrecognized settlement header']);
  }

  const lines: SettlementLine[] = [];
  const duplicates: SettlementDuplicateLine[] = [];
  const malformed: SettlementMalformedLine[] = [];
  const firstByReference = new Map<string, SettlementLine>();

  for (let index = 1; index < rows.length; index += 1) {
    const fields = rows[index];
    const lineNumber = index + 1;
    const raw = sanitizeDiagnostic(fields.join(','));

    if (fields.every((field) => field.trim() === '')) {
      continue;
    }

    if (fields.length !== 4) {
      malformed.push({
        lineNumber,
        raw,
        reason: `expected 4 columns, received ${fields.length}`,
      });
      continue;
    }

    const paylinkReference = fields[0].trim();
    const billerReference = fields[1].trim();
    const amountRaw = fields[2].trim();
    const currency = fields[3].trim().toUpperCase();

    if (!paylinkReference) {
      malformed.push({
        lineNumber,
        raw,
        reason: 'missing paylinkReference',
      });
      continue;
    }

    if (currency !== 'EGP') {
      malformed.push({
        lineNumber,
        raw,
        reason: `unsupported currency "${currency}"`,
      });
      continue;
    }

    let amountPiasters: number;
    try {
      amountPiasters = toMinorUnits(amountRaw);
    } catch {
      malformed.push({
        lineNumber,
        raw,
        reason: 'invalid EGP amount',
      });
      continue;
    }

    const line: SettlementLine = {
      lineNumber,
      paylinkReference,
      billerReference: billerReference
        ? sanitizeDiagnostic(billerReference)
        : undefined,
      amount: fromMinorUnits(amountPiasters),
      amountPiasters,
      currency: 'EGP',
    };

    const first = firstByReference.get(paylinkReference);
    if (first) {
      duplicates.push({ line, firstLineNumber: first.lineNumber });
    } else {
      firstByReference.set(paylinkReference, line);
      lines.push(line);
    }
  }

  return {
    lines,
    duplicates,
    malformed,
    errors: [],
    isValid: malformed.length === 0,
  };
}

function invalid(errors: readonly string[]): SettlementParseResult {
  return {
    lines: [],
    duplicates: [],
    malformed: [],
    errors,
    isValid: false,
  };
}

function sanitizeDiagnostic(value: string): string {
  return value
    .replace(CARD_PATTERN, '[REDACTED_CARD]')
    .replace(SECRET_PATTERN, '$1=[REDACTED]')
    .slice(0, 512);
}
