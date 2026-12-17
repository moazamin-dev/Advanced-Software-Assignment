import { BillInquiryRequest, BillerPaymentRequest } from '../../contracts';

export const ELECTROCO_BASE_URL = 'https://electroco.test';
export const ELECTROCO_HMAC_SECRET = 'electroco-test-secret';
export const ELECTROCO_NOW = new Date('2026-12-17T10:20:30.000Z');
export const ELECTROCO_PAYLINK_REFERENCE = 'PL-2026-0000001';

export const inquiryRequest: BillInquiryRequest = {
  billerCode: 'ELECTROCO',
  serviceCode: 'ELECTRICITY',
  subscriberIdentifier: 'SUB-123',
  inputFields: { meterNumber: 'M-1' },
};

export const paymentRequest: BillerPaymentRequest = {
  paymentRef: ELECTROCO_PAYLINK_REFERENCE,
  billerCode: 'ELECTROCO',
  quoteId: 'QUOTE-1',
  subscriberIdentifier: 'SUB-123',
  amount: '100.00',
  currency: 'EGP',
};

export const inquirySuccessResponse = {
  billAmountPiasters: 12550,
  quoteId: 'QUOTE-1',
  expiresAt: '2026-12-24T10:20:30.000Z',
};

export const paymentSuccessResponse = {
  status: 'CONFIRMED',
  billerReference: 'ELECTROCO-REF-1',
};

export const statusResponses = {
  confirmed: { status: 'CONFIRMED', billerReference: 'ELECTROCO-REF-1' },
  refused: { status: 'REFUSED' },
  pending: { status: 'PENDING' },
} as const;

export const businessErrorResponse = {
  status: 'REFUSED',
  errorCode: 'INVALID_METER',
  errorMessage: 'Meter was not found',
};
