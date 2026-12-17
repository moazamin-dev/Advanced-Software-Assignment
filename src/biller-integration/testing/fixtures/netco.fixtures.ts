import { BillerPaymentRequest } from '../../contracts';
import { NetCoBatchEntry } from '../../providers/netco/netco.contract';

export const NETCO_PAYLINK_REFERENCE = 'PL-2026-0000004';

export const netCoPaymentRequest: BillerPaymentRequest = {
  paymentRef: NETCO_PAYLINK_REFERENCE,
  billerCode: 'NETCO',
  quoteId: 'QUOTE-N-1',
  subscriberIdentifier: 'SUB-789',
  amount: '100.00',
  currency: 'EGP',
};

export const netCoBatchEntries: readonly NetCoBatchEntry[] = [
  {
    paylinkReference: NETCO_PAYLINK_REFERENCE,
    quoteId: 'QUOTE-N-1',
    subscriberIdentifier: 'SUB-789',
    amountPiasters: 10000,
    currency: 'EGP',
    createdAt: '2026-12-17T10:20:30.000Z',
  },
  {
    paylinkReference: 'PL-2026-0000005',
    quoteId: 'QUOTE-N-2',
    subscriberIdentifier: 'SUB,790',
    amountPiasters: 25050,
    currency: 'EGP',
    createdAt: '2026-12-17T10:21:30.000Z',
  },
];

export const netCoResultCsv = [
  'paylinkReference,status,billerReference,amountPiasters',
  'PL-1,PAID,NETCO-REF-1,10000',
  'PL-2,REFUSED,,10000',
  'PL-3,PAID,NETCO-REF-3,10000',
  'PL-3,PAID,NETCO-REF-3,10000',
  'PL-X,PAID,NETCO-REF-X,10000',
  'PL-5,MAYBE,,10000',
].join('\r\n');

export const netCoExpectedReferences = ['PL-1', 'PL-2', 'PL-3', 'PL-4', 'PL-5'];
