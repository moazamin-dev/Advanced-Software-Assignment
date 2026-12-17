import { PaymentRecord } from '../payments/payment.contract';
import { renderPaymentNotification } from './payment-notification.template';

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-2026-0000003',
    billerCode: 'TOPUPNET',
    customerId: 'customer-1',
    state: 'COMPLETED',
    principalAmount: '100.00',
    serviceFee: '2.50',
    totalAmount: '102.50',
    commissionAmount: '1.00',
    currency: 'EGP',
    createdAt: new Date('2026-12-16T10:20:30.000Z'),
    ...overrides,
  };
}

describe('renderPaymentNotification', () => {
  it('renders a clear completed message for a customer', () => {
    const rendered = renderPaymentNotification({
      payment: payment(),
      recipientType: 'CUSTOMER',
      channel: 'SMS',
    });

    expect(rendered.body).toContain('PL-2026-0000003');
    expect(rendered.body).toContain('TOPUPNET');
    expect(rendered.body).toContain('100.00');
    expect(rendered.body).toContain('2.50');
    expect(rendered.body).toContain('102.50');
    expect(rendered.body).toContain('completed');
    expect(rendered.body).not.toContain('undefined');
  });

  it('renders an agent-specific completed message for the terminal', () => {
    const rendered = renderPaymentNotification({
      payment: payment({ agentId: 'agent-1' }),
      recipientType: 'AGENT',
      channel: 'IN_TERMINAL',
    });

    expect(rendered.body).toContain('agent');
    expect(rendered.body).toContain('1.00');
    expect(rendered.body).toContain('completed');
  });

  it('renders a failed message explaining the held amount is returned', () => {
    const rendered = renderPaymentNotification({
      payment: payment({ state: 'FAILED' }),
      recipientType: 'CUSTOMER',
      channel: 'PUSH',
    });

    expect(rendered.body).toContain('failed');
    expect(rendered.body).toContain('102.50');
    expect(rendered.body).toContain('returned');
  });

  it('renders an agent failure message', () => {
    const rendered = renderPaymentNotification({
      payment: payment({ state: 'FAILED', agentId: 'agent-1' }),
      recipientType: 'AGENT',
      channel: 'SMS',
    });

    expect(rendered.body).toContain('agent');
    expect(rendered.body).toContain('failed');
    expect(rendered.body).toContain('returned');
  });

  it('redacts card-like values and secrets from payment text', () => {
    const rendered = renderPaymentNotification({
      payment: payment({
        state: 'FAILED',
        failureReason:
          'card 4111 1111 1111 1111 declined; apiKey=super-secret',
      }),
      recipientType: 'CUSTOMER',
      channel: 'SMS',
    });

    expect(rendered.body).not.toContain('4111 1111 1111 1111');
    expect(rendered.body).not.toContain('super-secret');
    expect(rendered.body).toContain('[REDACTED_CARD]');
  });
});
