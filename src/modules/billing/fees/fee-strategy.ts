import { Money } from '../../../common/money/money';

export type FeeStrategyType = 'FIXED' | 'PERCENTAGE' | 'TIERED';

export interface FeeStrategy {
  readonly type: FeeStrategyType;
  calculate(principal: Money): Money;
}

export interface FixedFeeConfig {
  fee: string; // EGP decimal
}

export class FixedFeeStrategy implements FeeStrategy {
  readonly type: FeeStrategyType = 'FIXED';
  private readonly fee: Money;

  constructor(config: FixedFeeConfig) {
    this.fee = Money.parse(config.fee).roundToCents();
  }

  calculate(_principal: Money): Money {
    void _principal;
    return this.fee;
  }
}

export interface PercentageFeeConfig {
  rate: string; // decimal rate, e.g. "0.015" for 1.5%
  minimumFee: string;
}

export class PercentageFeeStrategy implements FeeStrategy {
  readonly type: FeeStrategyType = 'PERCENTAGE';
  private readonly rate: string;
  private readonly minimumFee: Money;

  constructor(config: PercentageFeeConfig) {
    this.rate = config.rate;
    this.minimumFee = Money.parse(config.minimumFee).roundToCents();
  }

  calculate(principal: Money): Money {
    const raw = principal.multiply(this.rate).roundToCents();
    return Money.max(raw, this.minimumFee);
  }
}

export interface TieredFeeConfig {
  /** fee when principal <= threshold */
  tier1Fee: string;
  /** fee when principal > threshold */
  tier2Fee: string;
  threshold: string;
}

export class TieredFeeStrategy implements FeeStrategy {
  readonly type: FeeStrategyType = 'TIERED';
  private readonly tier1Fee: Money;
  private readonly tier2Fee: Money;
  private readonly threshold: Money;

  constructor(config: TieredFeeConfig) {
    this.tier1Fee = Money.parse(config.tier1Fee).roundToCents();
    this.tier2Fee = Money.parse(config.tier2Fee).roundToCents();
    this.threshold = Money.parse(config.threshold).roundToCents();
  }

  calculate(principal: Money): Money {
    return principal.cmp(this.threshold) <= 0 ? this.tier1Fee : this.tier2Fee;
  }
}

export type FeeConfig = FixedFeeConfig | PercentageFeeConfig | TieredFeeConfig;

export function buildFeeStrategy(type: FeeStrategyType, config: FeeConfig): FeeStrategy {
  switch (type) {
    case 'FIXED':
      return new FixedFeeStrategy(config as FixedFeeConfig);
    case 'PERCENTAGE':
      return new PercentageFeeStrategy(config as PercentageFeeConfig);
    case 'TIERED':
      return new TieredFeeStrategy(config as TieredFeeConfig);
    default: {
      const exhaustive: never = type;
      throw new Error(`Unsupported fee strategy type: ${String(exhaustive)}`);
    }
  }
}
