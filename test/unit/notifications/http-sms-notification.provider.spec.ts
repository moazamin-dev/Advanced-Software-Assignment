import { HttpSmsNotificationProvider } from '../../../src/modules/notifications/providers/http-sms-notification.provider';
import { NotificationSendInput } from '../../../src/modules/notifications/notification-provider';

const input: NotificationSendInput = {
  channel: 'SMS',
  kind: 'FAILED',
  recipientType: 'CUSTOMER',
  recipientAccountId: 'account-1',
  mobileNumber: '01000000000',
  paymentRef: 'pay-1',
  message: 'Payment failed',
};

describe('HttpSmsNotificationProvider', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('posts the delivery intent to the configured gateway', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(0),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await new HttpSmsNotificationProvider('http://sms-gateway:8080/').send(input);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://sms-gateway:8080/sms');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      paymentRef: 'pay-1',
      mobileNumber: '01000000000',
      kind: 'FAILED',
    });
  });

  it('throws on a non-2xx response so the retry policy can engage', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      arrayBuffer: async () => new ArrayBuffer(0),
    }) as unknown as typeof fetch;

    await expect(
      new HttpSmsNotificationProvider('http://sms-gateway:8080').send(input),
    ).rejects.toThrow('SMS gateway returned 503');
  });
});
