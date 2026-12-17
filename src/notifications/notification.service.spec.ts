import { PaymentRecord } from '../payments/payment.contract';
import { NotificationService } from './notification.service';
import { InMemoryNotificationRepository } from './testing/in-memory-notification.repository';
import { createFakeNotificationProviders } from './testing/fake-notification.providers';

const NOW = new Date('2026-12-17T10:20:30.000Z');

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

function createHarness() {
  let sequence = 0;
  const repository = new InMemoryNotificationRepository();
  const providers = createFakeNotificationProviders();
  const service = new NotificationService({
    repository,
    providers: Object.values(providers),
    now: () => NOW,
    idFactory: () => `notification-${++sequence}`,
  });

  return { repository, providers, service };
}

describe('NotificationService', () => {
  it('fans out completed customer payments to SMS and push', async () => {
    const harness = createHarness();
    const record = payment();

    const result = await harness.service.notifyPaymentOutcome(record);

    expect(result.skipped).toBe(false);
    const notifications = await harness.repository.listByPayment(
      record.paymentRef,
    );
    expect(notifications.map((item) => item.channel).sort()).toEqual([
      'PUSH',
      'SMS',
    ]);
    expect(notifications.every((item) => item.status === 'DELIVERED')).toBe(
      true,
    );
    expect(harness.providers.SMS.sent).toHaveLength(1);
    expect(harness.providers.PUSH.sent).toHaveLength(1);
    expect(harness.providers.IN_TERMINAL.sent).toHaveLength(0);
  });

  it('fans out agent payments to customer SMS/push and agent SMS/terminal', async () => {
    const harness = createHarness();
    const record = payment({ agentId: 'agent-1' });

    await harness.service.notifyPaymentOutcome(record);

    const notifications = await harness.repository.listByPayment(
      record.paymentRef,
    );
    expect(notifications).toHaveLength(4);
    expect(notifications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel: 'SMS',
          recipientType: 'CUSTOMER',
          recipientId: 'customer-1',
        }),
        expect.objectContaining({
          channel: 'PUSH',
          recipientType: 'CUSTOMER',
        }),
        expect.objectContaining({
          channel: 'SMS',
          recipientType: 'AGENT',
          recipientId: 'agent-1',
        }),
        expect.objectContaining({
          channel: 'IN_TERMINAL',
          recipientType: 'AGENT',
        }),
      ]),
    );
    expect(harness.providers.IN_TERMINAL.sent).toHaveLength(1);
  });

  it('fans out failed payments independently per channel', async () => {
    const harness = createHarness();
    const record = payment({ state: 'FAILED' });

    await harness.service.notifyPaymentOutcome(record);

    const notifications = await harness.repository.listByPayment(
      record.paymentRef,
    );
    expect(notifications).toHaveLength(2);
    expect(
      notifications.every(
        (item) =>
          item.paymentState === 'FAILED' &&
          item.message.toLowerCase().includes('failed'),
      ),
    ).toBe(true);
    expect(harness.providers.SMS.sent).toHaveLength(1);
    expect(harness.providers.PUSH.sent).toHaveLength(1);
  });

  it('sends zero notifications for rejected payments', async () => {
    const harness = createHarness();
    const record = payment({ state: 'REJECTED' });

    const result = await harness.service.notifyPaymentOutcome(record);

    expect(result.skipped).toBe(true);
    expect(await harness.repository.listByPayment(record.paymentRef)).toHaveLength(
      0,
    );
    expect(harness.providers.SMS.attempts).toHaveLength(0);
    expect(harness.providers.PUSH.attempts).toHaveLength(0);
    expect(harness.providers.IN_TERMINAL.attempts).toHaveLength(0);
  });

  it('keeps other channels running when one provider fails and never changes payment state', async () => {
    const harness = createHarness();
    const record = payment();
    const before = JSON.stringify(record);
    harness.providers.SMS.failWith(
      new Error(
        'SMS down; apiKey=super-secret; card 4111 1111 1111 1111',
      ),
    );

    const result = await harness.service.notifyPaymentOutcome(record);

    expect(harness.providers.SMS.attempts).toHaveLength(1);
    expect(harness.providers.PUSH.sent).toHaveLength(1);
    expect(result.failed).toHaveLength(1);

    const sms = (
      await harness.repository.listByPayment(record.paymentRef)
    ).find((item) => item.channel === 'SMS');
    expect(sms).toMatchObject({
      status: 'PENDING',
      attemptCount: 1,
    });
    expect(sms?.lastError).not.toContain('super-secret');
    expect(sms?.lastError).not.toContain('4111 1111 1111 1111');

    expect(JSON.stringify(record)).toBe(before);
    expect(record.state).toBe('COMPLETED');
  });
});
