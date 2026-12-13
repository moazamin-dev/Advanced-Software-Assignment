import Decimal from 'decimal.js';
import { ValueTransformer } from 'typeorm';
import { Money } from './money';

export const decimalTransformer: ValueTransformer = {
  to(value: string | null): string | null {
    if (value === null || value === undefined) {
      return null;
    }
    return Money.from(value).toString();
  },
  from(value: string | null): string | null {
    if (value === null || value === undefined) {
      return null;
    }
    return Money.from(new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)).toString();
  },
};
