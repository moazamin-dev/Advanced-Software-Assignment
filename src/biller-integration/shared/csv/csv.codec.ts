/** Minimal RFC 4180 CSV encoding/decoding used by the NetCo batch files. */

/** Raised when CSV text cannot be decoded. */
export class CsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Quotes a field only when it contains a comma, quote, or line break. */
export function encodeCsvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function encodeCsvRow(fields: readonly string[]): string {
  return fields.map(encodeCsvField).join(',');
}

/** Encodes rows with CRLF line endings and a trailing newline. */
export function encodeCsv(rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) {
    return '';
  }
  return `${rows.map(encodeCsvRow).join('\r\n')}\r\n`;
}

/** Parses CSV text, supporting quoted fields, escaped quotes, and CRLF/LF. */
export function parseCsv(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let recordStarted = false;
  let index = 0;

  while (index < input.length) {
    const character = input[index];

    if (inQuotes) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += character;
      index += 1;
      continue;
    }

    if (character === '"') {
      inQuotes = true;
      recordStarted = true;
      index += 1;
      continue;
    }

    if (character === ',') {
      row.push(field);
      field = '';
      recordStarted = true;
      index += 1;
      continue;
    }

    if (character === '\r' || character === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      recordStarted = false;
      index +=
        character === '\r' && input[index + 1] === '\n' ? 2 : 1;
      continue;
    }

    field += character;
    recordStarted = true;
    index += 1;
  }

  if (inQuotes) {
    throw new CsvParseError('Unterminated quoted CSV field');
  }

  if (recordStarted) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}
