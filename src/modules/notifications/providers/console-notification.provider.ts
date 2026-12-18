import { Logger } from '@nestjs/common';
import { NotificationProvider, NotificationSendInput } from '../notification-provider';

/** Dev-safe provider: logs delivery intent and never throws. */
export class ConsoleNotificationProvider implements NotificationProvider {
  private readonly logger = new Logger(ConsoleNotificationProvider.name);

  async send(input: NotificationSendInput): Promise<void> {
    this.logger.log(
      `[${input.channel}] ${input.kind} ${input.recipientType} payment=${input.paymentRef} account=${input.recipientAccountId ?? 'n/a'} mobile=${input.mobileNumber ?? 'n/a'} :: ${input.message}`,
    );
  }
}
