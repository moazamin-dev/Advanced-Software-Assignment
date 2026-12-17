import { Money } from '../../../common/money/money';

export const QUOTE_VALIDITY_DAYS = 7;
export const SINGLE_PAYMENT_MIN = '5.00';
export const SINGLE_PAYMENT_MAX = '10000.00';

export interface QuoteRecord {
  quoteId: string;
  billerCode: string;
  serviceCode?: string;
  subscriberIdentifier: string;
  billAmount: string; // 2dp
  quotedFee: string; // 2dp
  totalAmount: string; // 2dp
  currency: 'EGP';
  createdAt: Date;
  expiresAt: Date;
}

export function computeQuoteExpiry(createdAt: Date): Date {
  const expires = new Date(createdAt.getTime());
  expires.setUTCDate(expires.getUTCDate() + QUOTE_VALIDITY_DAYS);
  return expires;
}

export function isQuoteExpired(quote: Pick<QuoteRecord, 'expiresAt'>, now: Date): boolean {
  return now.getTime() > quote.expiresAt.getTime();
}

export function assertAmountWithinSinglePaymentLimits(amount: Money): void {
  const min = Money.parse(SINGLE_PAYMENT_MIN);
  const max = Money.parse(SINGLE_PAYMENT_MAX);
  if (amount.cmp(min) < 0 || amount.cmp(max) > 0) {
    throw new Error('Amount is outside the allowed single-payment limits (5.00 - 10000.00 EGP)');
  }
}

export function buildQuoteRecord(params: {
  quoteId: string;
  billerCode: string;
  serviceCode?: string;
  subscriberIdentifier: string;
  principal: Money;
  fee: Money;
  createdAt: Date;
}): QuoteRecord {
  const principal = params.principal.roundToCents();
  const fee = params.fee.roundToCents();
  assertAmountWithinSinglePaymentLimits(principal);
  const total = principal.add(fee).roundToCents();
  return {
    quoteId: params.quoteId,
    billerCode: params.billerCode,
    serviceCode: params.serviceCode,
    subscriberIdentifier: params.subscriberIdentifier,
    billAmount: principal.toString(),
    quotedFee: fee.toString(),
    totalAmount: total.toString(),
    currency: 'EGP',
    createdAt: params.createdAt,
    expiresAt: computeQuoteExpiry(params.createdAt),
  };
}
