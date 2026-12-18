import { NotificationProvider, NotificationSendInput } from '../notification-provider';

/**
 * HTTP SMS gateway provider used by the Compose stack and the full-stack
 * hard-case suite. Production/development without SMS_GATEWAY_URL keeps the
 * console provider; with a URL configured, delivery failures are surfaced to
 * NotificationsService so the durable retry/UNDELIVERED policy is exercised.
 */
export class HttpSmsNotificationProvider implements NotificationProvider {
  constructor(private readonly gatewayUrl: string) {}

  async send(input: NotificationSendInput): Promise<void> {
    const base = this.gatewayUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/sms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.SMS_PROVIDER_API_KEY ?? '',
      },
      body: JSON.stringify({
        channel: input.channel,
        recipientType: input.recipientType,
        recipientAccountId: input.recipientAccountId,
        mobileNumber: input.mobileNumber ?? null,
        paymentRef: input.paymentRef,
        kind: input.kind,
        message: input.message,
      }),
    });
    await response.arrayBuffer();
    if (!response.ok) {
      throw new Error(`SMS gateway returned ${response.status}`);
    }
  }
}
