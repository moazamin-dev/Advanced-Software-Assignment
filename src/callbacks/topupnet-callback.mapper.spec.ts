import { InvalidTopUpNetCallbackError } from './topupnet-callback.contract';
import { mapTopUpNetCallback } from './topupnet-callback.mapper';

const basePayload = {
  paylinkReference: 'PL-2026-0000003',
  status: 'SUCCESS',
  billerReference: 'BILLER-REF-1',
  transactionId: 'TX-1',
  errorCode: 'E-1',
  errorMessage: 'Provider accepted the top-up',
};

describe('mapTopUpNetCallback', () => {
  it.each([
    ['SUCCESS', 'COMPLETED'],
    ['CONFIRMED', 'COMPLETED'],
    ['PAID', 'COMPLETED'],
    ['FAILED', 'FAILED'],
    ['REFUSED', 'FAILED'],
    ['DECLINED', 'FAILED'],
  ] as const)('normalizes %s to %s', (status, outcome) => {
    const record = mapTopUpNetCallback({ ...basePayload, status });

    expect(record.outcome).toBe(outcome);
    expect(record.paylinkReference).toBe(basePayload.paylinkReference);
  });

  it('correlates only by paylinkReference', () => {
    const record = mapTopUpNetCallback({
      ...basePayload,
      billerReference: 'A-DIFFERENT-BILLER-REF',
      paymentReference: 'NOT-THE-CORRELATION-KEY',
    });

    expect(record.paylinkReference).toBe(basePayload.paylinkReference);
  });

  it.each([
    {},
    { paylinkReference: '' },
    { paylinkReference: '   ' },
    { billerReference: 'PL-2026-0000003' },
  ])('rejects a missing or blank paylinkReference: %p', (payload) => {
    expect(() =>
      mapTopUpNetCallback({ ...payload, status: 'SUCCESS' }),
    ).toThrow(InvalidTopUpNetCallbackError);
  });

  it.each([{}, { status: 'MAYBE' }, { status: 123 }])(
    'rejects a missing or unsupported status: %p',
    (payload) => {
      expect(() =>
        mapTopUpNetCallback({
          paylinkReference: basePayload.paylinkReference,
          ...payload,
        }),
      ).toThrow(InvalidTopUpNetCallbackError);
    },
  );

  it('drops secrets, card data, and unsanitized raw payloads', () => {
    const record = mapTopUpNetCallback({
      ...basePayload,
      errorMessage: 'Card 4111 1111 1111 1111 was declined',
      cardNumber: '4111111111111111',
      cvv: '987',
      secret: 'super-secret',
      rawPayload: '{"secret":"super-secret"}',
    });

    const serialized = JSON.stringify(record);

    expect(serialized).not.toContain('4111111111111111');
    expect(serialized).not.toContain('4111 1111 1111 1111');
    expect(serialized).not.toContain('987');
    expect(serialized).not.toContain('super-secret');
    expect(serialized).not.toContain('rawPayload');
    expect(record.sanitizedPayload.errorMessage).toContain(
      '[REDACTED_CARD]',
    );
    expect(Object.keys(record.sanitizedPayload).sort()).toEqual([
      'billerReference',
      'errorCode',
      'errorMessage',
      'paylinkReference',
      'status',
      'transactionId',
    ]);
  });

  it('does not echo raw payload values in validation errors', () => {
    try {
      mapTopUpNetCallback({
        paylinkReference: '',
        status: 'SUCCESS',
        cardNumber: '4111111111111111',
        secret: 'super-secret',
      });
      throw new Error('expected mapping to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidTopUpNetCallbackError);
      const message = (error as Error).message;
      expect(message).not.toContain('4111111111111111');
      expect(message).not.toContain('super-secret');
    }
  });
});
