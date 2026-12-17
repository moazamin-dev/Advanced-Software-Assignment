import { Currency } from '../../contracts';

/** NetCo daily CSV batch contract: no live timeout and no live re-query. */

export const NETCO_BILLER_CODE = 'NETCO';

export interface NetCoBatchEntry {
  readonly paylinkReference: string;
  readonly quoteId: string;
  readonly subscriberIdentifier: string;
  readonly amountPiasters: number;
  readonly currency: Currency;
  readonly createdAt: string;
}

export type NetCoResultStatus = 'PAID' | 'REFUSED';

export interface NetCoResultLine {
  readonly lineNumber: number;
  readonly paylinkReference: string;
  readonly status: NetCoResultStatus;
  readonly billerReference?: string;
  readonly amountPiasters?: number;
  readonly raw: string;
}

export interface NetCoDuplicateLine {
  readonly line: NetCoResultLine;
  readonly firstLineNumber: number;
}

export interface NetCoMalformedLine {
  readonly lineNumber: number;
  readonly raw: string;
  readonly reason: string;
}

export type NetCoUnresolvedReason =
  | 'MISSING_IN_RESULT'
  | 'DUPLICATE_LINE'
  | 'MALFORMED_LINE';

export interface NetCoUnresolvedReference {
  readonly paylinkReference: string;
  readonly reason: NetCoUnresolvedReason;
}

export interface NetCoResultReport {
  readonly paid: readonly NetCoResultLine[];
  readonly refused: readonly NetCoResultLine[];
  readonly duplicates: readonly NetCoDuplicateLine[];
  readonly unknown: readonly NetCoResultLine[];
  readonly malformed: readonly NetCoMalformedLine[];
  readonly unresolved: readonly NetCoUnresolvedReference[];
}

/** Raised when the optional NetCo batch integration is disabled. */
export class NetCoBatchDisabledError extends Error {
  constructor() {
    super('NetCo batch integration is disabled (NETCO_BATCH_ENABLED=false)');
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Raised for operations the batch-only biller cannot perform live. */
export class NetCoBatchUnsupportedError extends Error {
  constructor(readonly operation: string) {
    super(`NetCo batch integration does not support live ${operation}`);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** NETCO_BATCH_ENABLED must be exactly "true" (case-insensitive) to enable. */
export function isNetCoBatchEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.NETCO_BATCH_ENABLED?.trim().toLowerCase() === 'true';
}
