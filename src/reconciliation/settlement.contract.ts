/** Settlement-file contracts for reconciliation ingestion. */

export type SettlementFileStatus =
  | 'RECEIVED'
  | 'INVALID'
  | 'DUPLICATE'
  | 'PROCESSED';

export interface SettlementLine {
  readonly lineNumber: number;
  readonly paylinkReference: string;
  readonly billerReference?: string;
  readonly amount: string;
  readonly amountPiasters: number;
  readonly currency: 'EGP';
}

export interface SettlementDuplicateLine {
  readonly line: SettlementLine;
  readonly firstLineNumber: number;
}

export interface SettlementMalformedLine {
  readonly lineNumber: number;
  readonly raw: string;
  readonly reason: string;
}

export interface SettlementParseResult {
  readonly lines: readonly SettlementLine[];
  readonly duplicates: readonly SettlementDuplicateLine[];
  readonly malformed: readonly SettlementMalformedLine[];
  readonly errors: readonly string[];
  /** False when the file structure or any line is invalid. */
  readonly isValid: boolean;
}

export interface SettlementFileRecord {
  readonly id: string;
  readonly billerCode: string;
  readonly businessDate: string;
  readonly fileHash: string;
  readonly status: SettlementFileStatus;
  readonly lineCount: number;
  readonly duplicateLineCount: number;
  readonly malformedLineCount: number;
  readonly receivedAt: Date;
  readonly errors: readonly string[];
}
