import { BillInquiryRequest, BillerPaymentRequest } from '../../contracts';

export const TOPUPNET_BASE_URL = 'https://topupnet.test';
export const TOPUPNET_PAYLINK_REFERENCE = 'PL-2026-0000003';

export const topUpNetInquiryRequest: BillInquiryRequest = {
  billerCode: 'TOPUPNET',
  serviceCode: 'MOBILE_TOPUP',
  subscriberIdentifier: '01000000000',
  inputFields: { operator: 'VODAFONE' },
};

export const topUpNetPaymentRequest: BillerPaymentRequest = {
  paymentRef: TOPUPNET_PAYLINK_REFERENCE,
  billerCode: 'TOPUPNET',
  quoteId: 'QUOTE-T-1',
  subscriberIdentifier: '01000000000',
  amount: '50.00',
  currency: 'EGP',
};

export const topUpNetInquirySuccessResponse = {
  quoteId: 'QUOTE-T-1',
  amountMinorUnits: 5000,
  expiresAt: '2026-12-24T10:20:30.000Z',
};

export const topUpNetInquiryAmountStringResponse = {
  quoteId: 'QUOTE-T-1',
  amount: '50.0',
  expiresAt: '2026-12-24T10:20:30.000Z',
};

export const topUpNetPaymentAcceptedResponse = {
  status: 'ACCEPTED',
  transactionId: 'TX-1',
};

export const topUpNetStatusResponses = {
  confirmed: { status: 'CONFIRMED', transactionId: 'TX-1' },
  refused: { status: 'REFUSED' },
  pending: { status: 'PENDING', transactionId: 'TX-1' },
} as const;

export const topUpNetBusinessRefusalResponse = {
  status: 'REFUSED',
  errorCode: 'INVALID_MSISDN',
  errorMessage: 'Mobile number is not valid for this operator',
};
