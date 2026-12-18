export interface NotificationSendInput {
  channel: 'SMS' | 'PUSH';
  kind: 'COMPLETED' | 'FAILED';
  recipientType: 'CUSTOMER' | 'AGENT';
  recipientAccountId: string | null;
  mobileNumber?: string | null;
  paymentRef: string;
  message: string;
}

export interface NotificationProvider {
  send(input: NotificationSendInput): Promise<void>;
}

export const NOTIFICATION_PROVIDER = Symbol('NOTIFICATION_PROVIDER');
