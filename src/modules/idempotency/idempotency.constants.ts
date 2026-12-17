export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
export const IDEMPOTENCY_DEFAULT_TTL_HOURS = 24;

export const IDEMPOTENCY_ENDPOINTS = {
  cardTopUp: 'topups.card',
  agentCashTopUp: 'topups.agent-cash',
} as const;
