import { NotificationRecord } from './notification.contract';
import { NotificationRetryWorker } from './notification-retry.worker';
import { InMemoryNotificationRepository } from './testing/in-memory-notification.repository';
import { createFakeNotificationProviders } from './testing/fake-notification.providers';

const BASE_NOW = new Date('2026-12-17T10:20:30.000Z');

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
    status: 'PENDING',
    attemptCount: 1,
    nextRetryAt: BASE_NOW,
    subject: 'PayLink payment completed',
    message: 'Payment completed',
    createdAt: new Date('2026-12-17T10:19:30.000Z'),
    ...overrides,
  };
}

function createHarness() {
  let now = BASE_NOW;
  const repository = new InMemoryNotificationRepository();
  const providers = createFakeNotificationProviders();
  const worker = new NotificationRetryWorker({
    repository,
    providers: Object.values(providers),
    now: () => now,
  });

  return {
    repository,
    providers,
    worker,
    advanceTo: (date: Date) => {
      now = date;
    },
  };
}

describe('NotificationRetryWorker', () => {
  it('retries a failed SMS without re-sending a delivered push', async () => {
    const harness = createHarness();
    await harness.repository.save(
      notification({ id: 'sms-1', channel: 'SMS', attemptCount: 1 }),
    );
    await harness.repository.save(
      notification({
        id: 'push-1',
        channel: 'PUSH',
        status: 'DELIVERED',
        attemptCount: 1,
        nextRetryAt: BASE_NOW,
      }),
    );

    const result = await harness.worker.runDue();

    expect(result.processed).toHaveLength(1);
    expect(harness.providers.SMS.attempts).toHaveLength(1);
    expect(harness.providers.PUSH.attempts).toHaveLength(0);
    expect(await harness.repository.findById('sms-1')).toMatchObject({
      status: 'DELIVERED',
      attemptCount: 2,
    });
    expect(await harness.repository.findById('push-1')).toMatchObject({
      status: 'DELIVERED',
      attemptCount: 1,
    });
  });

  it('resumes from persisted attempt count and nextAttemptAt after restart', async () => {
    const harness = createHarness();
    await harness.repository.save(
      notification({
        id: 'sms-1',
        attemptCount: 2,
        nextRetryAt: new Date(BASE_NOW.getTime() + 45_000),
      }),
    );

    const beforeDue = await harness.worker.runDue();
    expect(beforeDue.processed).toHaveLength(0);
    expect(harness.providers.SMS.attempts).toHaveLength(0);

    harness.advanceTo(new Date(BASE_NOW.getTime() + 45_000));
    const afterDue = await harness.worker.runDue();

    expect(afterDue.processed).toHaveLength(1);
    expect(harness.providers.SMS.attempts).toHaveLength(1);
    expect(await harness.repository.findById('sms-1')).toMatchObject({
      status: 'DELIVERED',
      attemptCount: 3,
    });
  });

  it('schedules the next backoff delay after a failed retry', async () => {
    const harness = createHarness();
    harness.providers.SMS.failWith(new Error('SMS gateway unavailable'));
    await harness.repository.save(
      notification({ id: 'sms-1', attemptCount: 1 }),
    );

    await harness.worker.runDue();

    expect(await harness.repository.findById('sms-1')).toMatchObject({
      status: 'PENDING',
      attemptCount: 2,
      nextRetryAt: new Date(BASE_NOW.getTime() + 45_000),
      lastError: 'SMS gateway unavailable',
    });
  });

  it('marks UNDELIVERED after the fourth attempt fails', async () => {
    const harness = createHarness();
    harness.providers.SMS.failWith(new Error('permanent SMS failure'));
    await harness.repository.save(
      notification({ id: 'sms-1', attemptCount: 3 }),
    );

    const result = await harness.worker.runDue();

    expect(result.undelivered).toHaveLength(1);
    expect(await harness.repository.findById('sms-1')).toMatchObject({
      status: 'UNDELIVERED',
      attemptCount: 4,
      nextRetryAt: undefined,
      lastError: 'permanent SMS failure',
    });
  });

  it('keeps payment state untouched during a provider outage', async () => {
    const harness = createHarness();
    harness.providers.SMS.failWith(new Error('provider down'));
    await harness.repository.save(
      notification({
        id: 'sms-1',
        attemptCount: 1,
        paymentState: 'COMPLETED',
      }),
    );

    await harness.worker.runDue();

    const stored = await harness.repository.findById('sms-1');
    expect(stored?.paymentState).toBe('COMPLETED');
    expect(stored?.status).toBe('PENDING');
  });

  it('sanitizes the last error before persisting it', async () => {
    const harness = createHarness();
    harness.providers.SMS.failWith(
      new Error('gateway error; apiKey=super-secret; card 4111 1111 1111 1111'),
    );
    await harness.repository.save(notification({ id: 'sms-1' }));

    await harness.worker.runDue();

    const stored = await harness.repository.findById('sms-1');
    expect(stored?.lastError).not.toContain('super-secret');
    expect(stored?.lastError).not.toContain('4111 1111 1111 1111');
    expect(stored?.lastError).toContain('[REDACTED_CARD]');
  });
});
