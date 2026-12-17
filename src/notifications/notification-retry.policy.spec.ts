import {
  isTerminalNotificationAttempt,
  nextRetryAt,
  NOTIFICATION_MAX_ATTEMPTS,
  NOTIFICATION_RETRY_DELAYS_MS,
  retryDelayAfterAttempt,
} from './notification-retry.policy';

describe('notification retry policy', () => {
  it('defines three delays for exactly four total attempts', () => {
    expect(NOTIFICATION_MAX_ATTEMPTS).toBe(4);
    expect(NOTIFICATION_RETRY_DELAYS_MS).toEqual([
      10_000,
      45_000,
      150_000,
    ]);
  });

  it.each([
    [1, 10_000],
    [2, 45_000],
    [3, 150_000],
    [4, undefined],
  ])('returns the delay after attempt %i', (attempt, expected) => {
    expect(retryDelayAfterAttempt(attempt)).toBe(expected);
  });

  it('computes the next attempt time from the persisted attempt count', () => {
    const now = new Date('2026-12-17T10:20:30.000Z');

    expect(nextRetryAt(1, now)?.toISOString()).toBe(
      '2026-12-17T10:20:40.000Z',
    );
    expect(nextRetryAt(2, now)?.toISOString()).toBe(
      '2026-12-17T10:21:15.000Z',
    );
    expect(nextRetryAt(3, now)?.toISOString()).toBe(
      '2026-12-17T10:23:00.000Z',
    );
    expect(nextRetryAt(4, now)).toBeUndefined();
  });

  it.each([
    [1, false],
    [2, false],
    [3, false],
    [4, true],
    [5, true],
  ])('marks attempt %i terminal only after the fourth', (attempt, terminal) => {
    expect(isTerminalNotificationAttempt(attempt)).toBe(terminal);
  });
});
