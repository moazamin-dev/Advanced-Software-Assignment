export const EDITABLE_CONFIG_KEYS = new Set([
  'fees.electricity.fixed',
  'fees.water.fixed',
  'fees.mobile_topup.rate_percent',
  'fees.mobile_topup.min_fee',
  'fees.internet.tier_threshold',
  'fees.internet.tier_below_or_equal_fee',
  'fees.internet.tier_above_fee',
  'limits.single_payment.min',
  'limits.single_payment.max',
  'limits.daily_payment.basic',
  'limits.daily_payment.verified',
  'limits.daily_topup.basic',
  'limits.daily_topup.verified',
]);

export const MONEY_KEYS = new Set([
  'fees.electricity.fixed',
  'fees.water.fixed',
  'fees.mobile_topup.min_fee',
  'fees.internet.tier_threshold',
  'fees.internet.tier_below_or_equal_fee',
  'fees.internet.tier_above_fee',
  'limits.single_payment.min',
  'limits.single_payment.max',
  'limits.daily_payment.basic',
  'limits.daily_payment.verified',
  'limits.daily_topup.basic',
  'limits.daily_topup.verified',
]);

export const PERCENT_KEYS = new Set(['fees.mobile_topup.rate_percent']);
