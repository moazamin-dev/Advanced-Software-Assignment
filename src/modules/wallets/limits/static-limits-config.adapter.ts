import { Injectable } from '@nestjs/common';
import { VerificationLevel } from '../../../common/contracts/enums';
import { AccountLimits, LimitsConfigPort } from '../../../common/contracts/ports';
import { Money } from '../../../common/money/money';

const STATIC_LIMITS: Record<VerificationLevel, AccountLimits> = {
  [VerificationLevel.BASIC]: {
    dailyPayment: Money.from('5000.00'),
    dailyTopUp: Money.from('30000.00'),
    singlePaymentMin: Money.from('5.00'),
    singlePaymentMax: Money.from('10000.00'),
  },
  [VerificationLevel.VERIFIED]: {
    dailyPayment: Money.from('30000.00'),
    dailyTopUp: Money.from('100000.00'),
    singlePaymentMin: Money.from('5.00'),
    singlePaymentMax: Money.from('10000.00'),
  },
};

@Injectable()
export class StaticLimitsConfigAdapter implements LimitsConfigPort {
  async getLimits(level: VerificationLevel): Promise<AccountLimits> {
    return STATIC_LIMITS[level];
  }
}
