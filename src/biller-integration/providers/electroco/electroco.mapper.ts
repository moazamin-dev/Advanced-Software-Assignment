import { BillInquiryRequest, BillQuote, BillerResult } from '../../contracts';
import { fromMinorUnits } from '../../shared/money/egp-minor-units';
import {
  ELECTROCO_BILLER_CODE,
  ElectroCoResponseError,
} from './electroco.contract';

function asRecord(response: unknown): Record<string, unknown> {
  if (
    typeof response !== 'object' ||
    response === null ||
    Array.isArray(response)
  ) {
    throw new ElectroCoResponseError(
      'ElectroCo response must be a JSON object',
      response,
    );
  }
  return response as Record<string, unknown>;
}

function readNonBlankString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

export function mapInquiryResponse(
  request: BillInquiryRequest,
  response: unknown,
): BillQuote {
  const body = asRecord(response);

  const errorCode = readNonBlankString(body.errorCode);
  if (errorCode) {
    throw new ElectroCoResponseError(
      `ElectroCo inquiry was refused with code ${errorCode}`,
      response,
    );
  }

  const billAmountPiasters = body.billAmountPiasters;
  if (
    typeof billAmountPiasters !== 'number' ||
    !Number.isSafeInteger(billAmountPiasters) ||
    billAmountPiasters < 0
  ) {
    throw new ElectroCoResponseError(
      'ElectroCo inquiry response is missing a valid billAmountPiasters',
      response,
    );
  }

  const quoteId = readNonBlankString(body.quoteId);
  if (!quoteId) {
    throw new ElectroCoResponseError(
      'ElectroCo inquiry response is missing quoteId',
      response,
    );
  }

  const expiresAtRaw = body.expiresAt;
  if (typeof expiresAtRaw !== 'string') {
    throw new ElectroCoResponseError(
      'ElectroCo inquiry response is missing expiresAt',
      response,
    );
  }

  const expiresAt = new Date(expiresAtRaw);
  if (Number.isNaN(expiresAt.getTime())) {
    throw new ElectroCoResponseError(
      'ElectroCo inquiry response has an invalid expiresAt',
      response,
    );
  }

  return {
    quoteId,
    billerCode: ELECTROCO_BILLER_CODE,
    serviceCode: request.serviceCode,
    subscriberIdentifier: request.subscriberIdentifier,
    billAmount: fromMinorUnits(billAmountPiasters),
    currency: 'EGP',
    expiresAt,
    rawResponse: response,
  };
}

/**
 * Maps a payment/status answer. An explicit business error is a refusal;
 * anything missing or unparseable is INDETERMINATE (`UNKNOWN`), never a
 * refusal, so funds stay held.
 */
export function mapResultResponse(response: unknown): BillerResult {
  const body = asRecord(response);

  const errorCode = readNonBlankString(body.errorCode);
  if (errorCode) {
    return {
      outcome: 'FAILED',
      message: errorCode,
      rawResponse: response,
    };
  }

  const status = body.status;
  if (status === 'REFUSED') {
    return {
      outcome: 'FAILED',
      message:
        readNonBlankString(body.errorMessage) ?? 'ElectroCo refused the request',
      rawResponse: response,
    };
  }

  if (status === 'PENDING') {
    return {
      outcome: 'UNKNOWN',
      message: 'PENDING',
      rawResponse: response,
    };
  }

  if (status === 'CONFIRMED') {
    const billerReference = readNonBlankString(body.billerReference);
    if (!billerReference) {
      return indeterminate(
        'CONFIRMED response is missing billerReference',
        response,
      );
    }
    return {
      outcome: 'COMPLETED',
      billerReference,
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

/** Maps timeout, transport, HTTP, parsing, and validation errors to UNKNOWN. */
export function indeterminateResult(error: unknown): BillerResult {
  const detail = error instanceof Error ? error.message : String(error);
  return indeterminate(detail);
}
