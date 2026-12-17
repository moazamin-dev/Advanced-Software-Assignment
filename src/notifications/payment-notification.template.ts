import { PaymentRecord } from '../payments/payment.contract';
import {
  NotificationChannel,
  NotificationRecipientType,
} from './notification.contract';

export interface PaymentNotificationTemplateInput {
  readonly payment: PaymentRecord;
  readonly recipientType: NotificationRecipientType;
  readonly channel: NotificationChannel;
}

export interface RenderedNotification {
  readonly subject: string;
  readonly body: string;
}

const CARD_PATTERN = /\b\d(?:[ -]?\d){12,18}\b/g;
const SECRET_PATTERN =
  /\b(api[_-]?key|secret|token|authorization)\b\s*[:=]\s*\S+/gi;
const MAX_LENGTH = 512;

/** Redacts card-like numbers and key/token values, then truncates. */
export function sanitizeNotificationText(value: string): string {
  return value
    .replace(CARD_PATTERN, '[REDACTED_CARD]')
    .replace(SECRET_PATTERN, '$1=[REDACTED]')
    .slice(0, MAX_LENGTH);
}

/** Renders a customer/agent notification for a Completed or Failed payment. */
export function renderPaymentNotification(
  input: PaymentNotificationTemplateInput,
): RenderedNotification {
  const { payment, recipientType, channel } = input;

  if (payment.state !== 'COMPLETED' && payment.state !== 'FAILED') {
    throw new Error(
      `No payment notification is defined for state ${payment.state}`,
    );
  }

  const status = payment.state === 'COMPLETED' ? 'completed' : 'failed';
  const subject = `PayLink ${payment.paymentRef}: payment ${status}`;
  const reference = `Payment ${payment.paymentRef}: `;
  const amounts = `Principal ${payment.principalAmount} EGP, fee ${payment.serviceFee} EGP, total ${payment.totalAmount} EGP.`;

  let body: string;
  if (payment.state === 'COMPLETED') {
    body =
      recipientType === 'AGENT'
        ? `${reference}This agent payment to ${payment.billerCode} ${status}. ${amounts} Commission ${payment.commissionAmount} EGP.`
        : `${reference}Your ${payment.billerCode} payment ${status}. ${amounts}`;
  } else {
    const reason = payment.failureReason
      ? ` Reason: ${sanitizeNotificationText(payment.failureReason)}.`
      : '';
    body =
      recipientType === 'AGENT'
        ? `${reference}This agent payment to ${payment.billerCode} ${status}. Held amount ${payment.totalAmount} EGP is being returned to the wallet.${reason}`
        : `${reference}Your ${payment.billerCode} payment ${status}. The held amount of ${payment.totalAmount} EGP is being returned to your wallet.${reason}`;
  }

  if (channel === 'IN_TERMINAL') {
    body = `[TERMINAL] ${body}`;
  }

  return { subject, body };
}
