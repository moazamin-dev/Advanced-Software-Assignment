import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { cairoBusinessDayRange } from '../../common/clock/clock';
import { VerificationLevel } from '../../common/contracts/enums';
import type {
  ClockPort,
  LimitsConfigPort,
  WalletLedgerPort,
} from '../../common/contracts/ports';
import {
  CLOCK_PORT,
  LIMITS_CONFIG_PORT,
  WALLET_LEDGER_PORT,
} from '../../common/contracts/tokens';
import type { Id } from '../../common/contracts/views';
import { DailyTopUpLimitExceededError } from '../../common/errors/errors';
import { Money } from '../../common/money/money';

@Injectable()
export class TopUpLimitService {
  constructor(
    @Inject(WALLET_LEDGER_PORT)
    private readonly ledger: WalletLedgerPort,
    @Inject(LIMITS_CONFIG_PORT)
    private readonly limits: LimitsConfigPort,
    @Inject(CLOCK_PORT)
    private readonly clock: ClockPort,
  ) {}

  async assertWithinDailyCap(
    walletId: Id,
    level: VerificationLevel,
    amount: Money,
    manager: EntityManager,
  ): Promise<void> {
    const accountLimits = await this.limits.getLimits(level);
    const { fromUtc, toUtc } = this.dayRange(this.clock.now());
    const usedToday = await this.ledger.getTopUpTotal(walletId, fromUtc, toUtc, manager);

    if (usedToday.add(amount).gt(accountLimits.dailyTopUp)) {
      throw new DailyTopUpLimitExceededError(
        accountLimits.dailyTopUp.toString(),
        usedToday.toString(),
      );
    }
  }

  private dayRange(now: Date): { fromUtc: Date; toUtc: Date } {
    const { fromUtc, toUtc } = cairoBusinessDayRange(now);
    return { fromUtc, toUtc };
  }
}
