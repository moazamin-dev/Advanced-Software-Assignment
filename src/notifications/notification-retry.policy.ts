/**
 * Notification retry schedule: 4 total attempts, with 10 s, 45 s, and 2.5 min
 * delays between them. These delays are fixed core rules.
 */

export const NOTIFICATION_MAX_ATTEMPTS = 4;

export const NOTIFICATION_RETRY_DELAYS_MS = [
  10_000,
  45_000,
  150_000,
] as const;

/** Delay before the next attempt, given how many attempts have been made. */
export function retryDelayAfterAttempt(
  attemptCount: number,
): number | undefined {
  if (!Number.isInteger(attemptCount) || attemptCount < 1) {
    return undefined;
  }
  return NOTIFICATION_RETRY_DELAYS_MS[attemptCount - 1];
}

export function nextRetryAt(
  attemptCount: number,
  from: Date,
): Date | undefined {
  const delay = retryDelayAfterAttempt(attemptCount);
  return delay === undefined
    ? undefined
    : new Date(from.getTime() + delay);
}

export function isTerminalNotificationAttempt(
  attemptCount: number,
): boolean {
  return attemptCount >= NOTIFICATION_MAX_ATTEMPTS;
}
