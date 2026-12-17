export const settlementBillerCode = 'NETCO';
export const settlementBusinessDate = '2026-12-17';
export const settlementHeader =
  'paylinkReference,billerReference,amount,currency';

export const validSettlementCsv = [
  settlementHeader,
  'PL-1,NETCO-REF-1,100.00,EGP',
  'PL-2,NETCO-REF-2,50.5,EGP',
].join('\r\n');

export const mixedSettlementCsv = [
  settlementHeader,
  'PL-1,NETCO-REF-1,100.00,EGP',
  'PL-2,NETCO-REF-2,50.5,EGP',
  'PL-3,NETCO-REF-3,100.00,EGP',
  'PL-3,NETCO-REF-3,100.00,EGP',
  'PL-4,NETCO-REF-4,1.234,EGP',
  'PL-5,NETCO-REF-5,10.00,USD',
  'PL-6,NETCO-REF-6,10.00',
  'PL-7,NETCO-REF-7,10.00,EGP',
  'PL-9,card 4111 1111 1111 1111 apiKey=super-secret,not-an-amount,EGP',
].join('\r\n');
