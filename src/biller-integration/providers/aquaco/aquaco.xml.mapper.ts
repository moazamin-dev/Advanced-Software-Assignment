import { BillInquiryRequest, BillQuote, BillerResult } from '../../contracts';
import { fromMinorUnits } from '../../shared/money/egp-minor-units';
import { escapeXml } from '../../shared/xml/soap-envelope';
import {
  AQUACO_BILLER_CODE,
  AquaCoInquiryRequest,
  AquaCoPaymentRequest,
  AquaCoResponseError,
  AquaCoStatusRequest,
} from './aquaco.contract';

const ELEMENT_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

function element(name: string, value: string): string {
  if (!ELEMENT_NAME.test(name)) {
    throw new AquaCoResponseError(
      `Invalid AquaCo XML element name "${name}"`,
    );
  }
  return `<${name}>${escapeXml(value)}</${name}>`;
}

export function buildInquiryBody(request: AquaCoInquiryRequest): string {
  const inputFields = Object.entries(request.inputFields)
    .map(([name, value]) => element(name, value))
    .join('');

  return [
    element('serviceCode', request.serviceCode),
    element('subscriberIdentifier', request.subscriberIdentifier),
    `<inputFields>${inputFields}</inputFields>`,
  ].join('');
}

export function buildPaymentBody(request: AquaCoPaymentRequest): string {
  return [
    element('paylinkReference', request.paylinkReference),
    element('quoteId', request.quoteId),
    element('subscriberIdentifier', request.subscriberIdentifier),
    element('amountPiasters', String(request.amountPiasters)),
    element('currency', request.currency),
  ].join('');
}

export function buildStatusBody(request: AquaCoStatusRequest): string {
  return element('paylinkReference', request.paylinkReference);
}

export function mapInquiryResponse(
  request: BillInquiryRequest,
  response: unknown,
): BillQuote {
  const body = unwrapResponse(response);

  const errorCode = readString(body, 'errorCode');
  if (errorCode) {
    throw new AquaCoResponseError(
      `AquaCo inquiry was refused with code ${errorCode}`,
      response,
    );
  }

  const piastersText = readString(body, 'billAmountPiasters');
  if (!piastersText || !/^\d+$/.test(piastersText)) {
    throw new AquaCoResponseError(
      'AquaCo inquiry response is missing a valid billAmountPiasters',
      response,
    );
  }

  const billAmountPiasters = Number(piastersText);
  if (!Number.isSafeInteger(billAmountPiasters)) {
    throw new AquaCoResponseError(
      'AquaCo billAmountPiasters is too large to represent exactly',
      response,
    );
  }

  const quoteId = readString(body, 'quoteId');
  if (!quoteId) {
    throw new AquaCoResponseError(
      'AquaCo inquiry response is missing quoteId',
      response,
    );
  }

  const expiresAtRaw = readString(body, 'expiresAt');
  if (!expiresAtRaw) {
    throw new AquaCoResponseError(
      'AquaCo inquiry response is missing expiresAt',
      response,
    );
  }

  const expiresAt = new Date(expiresAtRaw);
  if (Number.isNaN(expiresAt.getTime())) {
    throw new AquaCoResponseError(
      'AquaCo inquiry response has an invalid expiresAt',
      response,
    );
  }

  return {
    quoteId,
    billerCode: AQUACO_BILLER_CODE,
    serviceCode: request.serviceCode,
    subscriberIdentifier: request.subscriberIdentifier,
    billAmount: fromMinorUnits(billAmountPiasters),
    currency: 'EGP',
    expiresAt,
    rawResponse: response,
  };
}

/**
 * Maps a payment/status answer. Explicit business errors are refusals;
 * missing or unparseable data is INDETERMINATE (`UNKNOWN`), never a refusal.
 */
export function mapResultResponse(response: unknown): BillerResult {
  const body = unwrapResponse(response);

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
        readString(body, 'errorMessage') ?? 'AquaCo refused the request',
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
    const billerReference = readString(body, 'billerReference');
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

/** Maps SOAP faults, parsing errors, timeouts, and transport errors to UNKNOWN. */
export function indeterminateResult(error: unknown): BillerResult {
  const detail = error instanceof Error ? error.message : String(error);
  return indeterminate(detail);
}

function unwrapResponse(response: unknown): Record<string, unknown> {
  const root = asRecord(response);
  const keys = Object.keys(root);

  if (keys.length !== 1) {
    throw new AquaCoResponseError(
      'AquaCo response must contain exactly one root element',
      response,
    );
  }

  return asRecord(root[keys[0]]);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AquaCoResponseError(
      'AquaCo response must be an XML object',
      value,
    );
  }
  return value as Record<string, unknown>;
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
