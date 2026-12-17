import { BillInquiryRequest, BillerPaymentRequest } from '../../contracts';

export const AQUACO_BASE_URL = 'https://aquaco.test';
export const AQUACO_PAYLINK_REFERENCE = 'PL-2026-0000002';

export const aquaCoInquiryRequest: BillInquiryRequest = {
  billerCode: 'AQUACO',
  serviceCode: 'WATER',
  subscriberIdentifier: 'SUB-456',
  inputFields: { accountNumber: 'A-1' },
};

export const aquaCoPaymentRequest: BillerPaymentRequest = {
  paymentRef: AQUACO_PAYLINK_REFERENCE,
  billerCode: 'AQUACO',
  quoteId: 'QUOTE-A-1',
  subscriberIdentifier: 'SUB-456',
  amount: '100.00',
  currency: 'EGP',
};

export const aquaCoInquirySuccessBody =
  '<InquiryResponse><billAmountPiasters>34000</billAmountPiasters><quoteId>QUOTE-A-1</quoteId><expiresAt>2026-12-24T10:20:30.000Z</expiresAt></InquiryResponse>';

export const aquaCoPaymentSuccessBody =
  '<PaymentResponse><status>CONFIRMED</status><billerReference>AQUACO-REF-1</billerReference></PaymentResponse>';

export const aquaCoStatusResponses = {
  confirmed:
    '<StatusResponse><status>CONFIRMED</status><billerReference>AQUACO-REF-1</billerReference></StatusResponse>',
  refused: '<StatusResponse><status>REFUSED</status></StatusResponse>',
  pending: '<StatusResponse><status>PENDING</status></StatusResponse>',
} as const;

export const aquaCoBusinessErrorBody =
  '<PaymentResponse><status>REFUSED</status><errorCode>INVALID_ACCOUNT</errorCode><errorMessage>Account not found</errorMessage></PaymentResponse>';

export const aquaCoFaultBody =
  '<soap:Fault><faultcode>soap:Server</faultcode><faultstring>AquaCo unavailable</faultstring></soap:Fault>';
