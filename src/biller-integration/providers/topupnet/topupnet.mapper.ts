import { BillInquiryRequest, BillQuote, BillerResult } from '../../contracts';
import {
  fromMinorUnits,
  toMinorUnits,
} from '../../shared/money/egp-minor-units';
import {
  TOPUPNET_BILLER_CODE,
  TopUpNetResponseError,
} from './topupnet.contract';

function asRecord(response: unknown): Record<string, unknown> {
  if (
    typeof response !== 'object' ||
    response === null ||
    Array.isArray(response)
  ) {
    throw new TopUpNetResponseError(
      'TopUpNet response must be a JSON object',
      response,
    );
  }
  return response as Record<string, unknown>;
}

function readString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

function readBillAmount(
  record: Record<string, unknown>,
  response: unknown,
): string {
  const minorUnits = record.amountMinorUnits;
  if (typeof minorUnits === 'number') {
    if (!Number.isSafeInteger(minorUnits) || minorUnits < 0) {
      throw new TopUpNetResponseError(
        'TopUpNet amountMinorUnits must be a non-negative safe integer',
        response,
      );
    }
    return fromMinorUnits(minorUnits);
  }

  const amount = readString(record, 'amount');
  if (amount) {
    try {
      return fromMinorUnits(toMinorUnits(amount));
    } catch {
      throw new TopUpNetResponseError(
        'TopUpNet amount is not a valid EGP decimal string',
        response,
      );
    }
  }

  throw new TopUpNetResponseError(
    'TopUpNet inquiry response is missing amountMinorUnits or amount',
    response,
  );
}

export function mapInquiryResponse(
  request: BillInquiryRequest,
  response: unknown,
): BillQuote {
  const body = asRecord(response);

  const errorCode = readString(body, 'errorCode');
  if (errorCode) {
    throw new TopUpNetResponseError(
      `TopUpNet inquiry was refused with code ${errorCode}`,
      response,
    );
  }

  const quoteId = readString(body, 'quoteId');
  if (!quoteId) {
    throw new TopUpNetResponseError(
      'TopUpNet inquiry response is missing quoteId',
      response,
    );
  }

  const expiresAtRaw = readString(body, 'expiresAt');
  if (!expiresAtRaw) {
    throw new TopUpNetResponseError(
      'TopUpNet inquiry response is missing expiresAt',
      response,
    );
  }

  const expiresAt = new Date(expiresAtRaw);
  if (Number.isNaN(expiresAt.getTime())) {
    throw new TopUpNetResponseError(
      'TopUpNet inquiry response has an invalid expiresAt',
      response,
    );
  }

  return {
    quoteId,
    billerCode: TOPUPNET_BILLER_CODE,
    serviceCode: request.serviceCode,
    subscriberIdentifier: request.subscriberIdentifier,
    billAmount: readBillAmount(body, response),
    currency: 'EGP',
    expiresAt,
    rawResponse: response,
  };
}

/**
 * Maps a submit/status answer. An accepted or pending submit stays PENDING
 * (`UNKNOWN`); only an explicit business refusal becomes `REFUSED` (`FAILED`).
 * Missing or unparseable data is INDETERMINATE.
 */
export function mapResultResponse(response: unknown): BillerResult {
  const body = asRecord(response);

  const errorCode = readString(body, 'errorCode');
  if (errorCode) {
    return {
      outcome: 'FAILED',
      message: errorCode,
      rawResponse: response,
    };
  }

  const status = readString(body, 'status');
  if (status === 'REFUSED') {
    return {
      outcome: 'FAILED',
      message:
        readString(body, 'errorMessage') ??
        'TopUpNet refused the request',
      rawResponse: response,
    };
  }

  if (status === 'ACCEPTED' || status === 'PENDING') {
    return {
      outcome: 'UNKNOWN',
      message: 'PENDING',
      rawResponse: response,
    };
  }

  if (status === 'CONFIRMED') {
    const transactionId = readString(body, 'transactionId');
    if (!transactionId) {
      return indeterminate(
        'CONFIRMED response is missing transactionId',
        response,
      );
    }
    return {
      outcome: 'COMPLETED',
      billerReference:
        readString(body, 'billerReference') ?? transactionId,
      rawResponse: response,
    };
  }

  return indeterminate('response is missing a valid status', response);
}

function indeterminate(reason: string, response?: unknown): BillerResult {
  return {
    outcome: 'UNKNOWN',
    message: `INDETERMINATE: ${reason}`,
    rawResponse: response,
  };
}

/** Maps timeouts, transport/HTTP errors, and parsing errors to UNKNOWN. */
export function indeterminateResult(error: unknown): BillerResult {
  const detail = error instanceof Error ? error.message : String(error);
  return indeterminate(detail);
}
