import { assertPaylinkReference } from '../biller-integration/shared/reference/paylink-reference';
import {
  InvalidTopUpNetCallbackError,
  TopUpNetCallbackOutcome,
  TopUpNetCallbackRecord,
} from './topupnet-callback.contract';

const STATUS_MAP: Readonly<Record<string, TopUpNetCallbackOutcome>> = {
  SUCCESS: 'COMPLETED',
  CONFIRMED: 'COMPLETED',
  PAID: 'COMPLETED',
  FAILED: 'FAILED',
  REFUSED: 'FAILED',
  DECLINED: 'FAILED',
};

/** Matches 13-19 digit card-like sequences, with optional spaces/hyphens. */
const CARD_PATTERN = /\b\d(?:[ -]?\d){12,18}\b/g;
const MAX_FIELD_LENGTH = 256;

/**
 * Correlates strictly by PayLink reference and normalizes the provider status.
 * The returned record contains only allowlisted, sanitized fields.
 */
export function mapTopUpNetCallback(payload: unknown): TopUpNetCallbackRecord {
  const body = asRecord(payload);
  const paylinkReference = readPaylinkReference(body.paylinkReference);

  const providerStatus =
    typeof body.status === 'string' ? body.status.trim().toUpperCase() : '';
  const outcome = STATUS_MAP[providerStatus];
  if (!outcome) {
    throw new InvalidTopUpNetCallbackError(
      'status is missing or unsupported',
    );
  }

  const billerReference = readSafeField(body, 'billerReference');
  const transactionId = readSafeField(body, 'transactionId');
  const errorCode = readSafeField(body, 'errorCode');
  const errorMessage = readSafeField(body, 'errorMessage');

  const sanitizedPayload: Record<string, string> = {
    paylinkReference,
    status: providerStatus,
  };
  if (billerReference) {
    sanitizedPayload.billerReference = billerReference;
  }
  if (transactionId) {
    sanitizedPayload.transactionId = transactionId;
  }
  if (errorCode) {
    sanitizedPayload.errorCode = errorCode;
  }
  if (errorMessage) {
    sanitizedPayload.errorMessage = errorMessage;
  }

  return {
    paylinkReference,
    outcome,
    providerStatus,
    billerReference,
    transactionId,
    errorCode,
    errorMessage,
    sanitizedPayload,
  };
}

function readPaylinkReference(value: unknown): string {
  try {
    return assertPaylinkReference(value as string);
  } catch {
    throw new InvalidTopUpNetCallbackError(
      'paylinkReference is missing or blank',
    );
  }
}

function readSafeField(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed === '' ? undefined : sanitizeValue(trimmed);
}

function sanitizeValue(value: string): string {
  return value
    .replace(CARD_PATTERN, '[REDACTED_CARD]')
    .slice(0, MAX_FIELD_LENGTH);
}

function asRecord(payload: unknown): Record<string, unknown> {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new InvalidTopUpNetCallbackError(
      'payload must be a JSON object',
    );
  }
  return payload as Record<string, unknown>;
}
