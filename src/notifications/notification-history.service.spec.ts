import { NotificationRecord } from './notification.contract';
import { NotificationHistoryService } from './notification-history.service';
import { InMemoryNotificationRepository } from './testing/in-memory-notification.repository';

function notification(
  overrides: Partial<NotificationRecord> = {},
): NotificationRecord {
  return {
    id: 'notification-1',
    paymentRef: 'PL-2026-0000003',
    paymentState: 'COMPLETED',
    channel: 'SMS',
    recipientType: 'CUSTOMER',
    recipientId: 'customer-1',
    status: 'DELIVERED',
    attemptCount: 1,
    subject: 'PayLink payment completed',
    message: 'Payment completed',
    createdAt: new Date('2026-12-17T10:20:30.000Z'),
    ...overrides,
  };
}

describe('NotificationHistoryService', () => {
  it('exposes per-channel status, attempts, and sanitized undelivered errors', async () => {
    const repository = new InMemoryNotificationRepository();
    await repository.save(
      notification({
        id: 'sms-1',
        channel: 'SMS',
        status: 'UNDELIVERED',
        attemptCount: 4,
        lastError:
          'gateway timeout; apiKey=super-secret; card 4111 1111 1111 1111',
      }),
    );
    await repository.save(
      notification({
        id: 'push-1',
        channel: 'PUSH',
        status: 'DELIVERED',
        attemptCount: 1,
      }),
    );
    await repository.save(
      notification({
        id: 'terminal-1',
        channel: 'IN_TERMINAL',
        recipientType: 'AGENT',
        recipientId: 'agent-1',
        status: 'PENDING',
        attemptCount: 2,
      }),
    );
    const service = new NotificationHistoryService(repository);

    const history = await service.forPayment('PL-2026-0000003');

    expect(history.paymentRef).toBe('PL-2026-0000003');
    expect(history.hasUndelivered).toBe(true);
    expect(history.entries).toHaveLength(3);

    const sms = history.entries.find((entry) => entry.channel === 'SMS');
    expect(sms).toMatchObject({
      status: 'UNDELIVERED',
      attemptCount: 4,
    });
    expect(sms?.lastError).not.toContain('super-secret');
    expect(sms?.lastError).not.toContain('4111 1111 1111 1111');
    expect(sms?.lastError).toContain('[REDACTED_CARD]');

    expect(
      history.entries.find((entry) => entry.channel === 'IN_TERMINAL'),
    ).toMatchObject({
      recipientType: 'AGENT',
      recipientId: 'agent-1',
      status: 'PENDING',
      attemptCount: 2,
    });
  });

  it('reports no undelivered notifications when all channels succeeded', async () => {
    const repository = new InMemoryNotificationRepository();
    await repository.save(notification({ channel: 'SMS' }));
    await repository.save(notification({ id: 'push-1', channel: 'PUSH' }));
    const service = new NotificationHistoryService(repository);

    const history = await service.forPayment('PL-2026-0000003');

    expect(history.hasUndelivered).toBe(false);
  });
});
