import { Inject, Injectable } from '@nestjs/common';
import { AuditAction, BillerServiceKind, VerificationLevel } from '../../common/contracts/enums';
import type { AuditWriter, ClockPort, DeniedAccessAuditor, LimitsConfigPort, RuntimeConfigPort, TransactionRunner } from '../../common/contracts/ports';
import { AUDIT_WRITER, CLOCK_PORT, DENIED_ACCESS_AUDITOR, SYSTEM_CONFIG_REPOSITORY, TRANSACTION_RUNNER } from '../../common/contracts/tokens';
import type { AuthenticatedActor, RuntimeConfigEntryView } from '../../common/contracts/views';
import { ConfigKeyNotFoundError, ConfigNotEditableError, InvalidConfigValueError } from '../../common/errors/errors';
import { Money } from '../../common/money/money';
import { EDITABLE_CONFIG_KEYS, MONEY_KEYS, PERCENT_KEYS } from './system-config.constants';
import { SystemConfigRepository } from './system-config.repository';

function actorRef(actor: AuthenticatedActor) { return { id: actor.accountId, type: actor.role as any }; }

@Injectable()
export class SystemConfigService implements RuntimeConfigPort, LimitsConfigPort {
  constructor(
    @Inject(SYSTEM_CONFIG_REPOSITORY) private readonly repo: SystemConfigRepository,
    @Inject(AUDIT_WRITER) private readonly audit: AuditWriter,
    @Inject(DENIED_ACCESS_AUDITOR) private readonly deniedAudit: DeniedAccessAuditor,
    @Inject(TRANSACTION_RUNNER) private readonly tx: TransactionRunner,
    @Inject(CLOCK_PORT) private readonly clock: ClockPort,
  ) {}

  async list(): Promise<RuntimeConfigEntryView[]> {
    return (await this.repo.list()).map((e) => this.repo.toView(e));
  }
  async listRuntimeEditable(): Promise<RuntimeConfigEntryView[]> {
    return (await this.list()).filter((e) => e.isRuntimeEditable);
  }

  async getMoney(key: string): Promise<Money> {
    const row = await this.repo.findByKey(key);
    if (!row) throw new ConfigKeyNotFoundError(key);
    return Money.from(row.configValue);
  }

  async getSinglePaymentLimits() {
    return { min: await this.getMoney('limits.single_payment.min'), max: await this.getMoney('limits.single_payment.max') };
  }

  async getLimits(level: VerificationLevel) {
    const single = await this.getSinglePaymentLimits();
    const dailyPayment = await this.getMoney(level === VerificationLevel.VERIFIED ? 'limits.daily_payment.verified' : 'limits.daily_payment.basic');
    const dailyTopUp = await this.getMoney(level === VerificationLevel.VERIFIED ? 'limits.daily_topup.verified' : 'limits.daily_topup.basic');
    return { dailyPayment, dailyTopUp, singlePaymentMin: single.min, singlePaymentMax: single.max };
  }

  /**
   * Returns the runtime fee configuration in the shape consumed by the billing
   * fee strategies (fixed `fee`, percentage `rate`/`minimumFee`, tiered
   * `tier1Fee`/`tier2Fee`/`threshold`).
   */
  async getFeeConfig(serviceKind: BillerServiceKind): Promise<Record<string, string>> {
    switch (serviceKind) {
      case BillerServiceKind.ELECTRICITY:
        return { fee: (await this.getMoney('fees.electricity.fixed')).toString() };
      case BillerServiceKind.WATER:
        return { fee: (await this.getMoney('fees.water.fixed')).toString() };
      case BillerServiceKind.MOBILE_TOPUP: {
        const ratePercent = Number(await this.getRaw('fees.mobile_topup.rate_percent'));
        return { rate: String(ratePercent / 100), minimumFee: (await this.getMoney('fees.mobile_topup.min_fee')).toString() };
      }
      case BillerServiceKind.INTERNET:
        return {
          tier1Fee: (await this.getMoney('fees.internet.tier_below_or_equal_fee')).toString(),
          tier2Fee: (await this.getMoney('fees.internet.tier_above_fee')).toString(),
          threshold: (await this.getMoney('fees.internet.tier_threshold')).toString(),
        };
    }
  }

  private async getRaw(key: string): Promise<string> {
    const row = await this.repo.findByKey(key);
    if (!row) throw new ConfigKeyNotFoundError(key);
    return row.configValue;
  }

  async update(actor: AuthenticatedActor, key: string, value: string, reason: string): Promise<RuntimeConfigEntryView> {
    if (!EDITABLE_CONFIG_KEYS.has(key)) {
      await this.deniedAudit.record({ actor: actorRef(actor), action: AuditAction.configUpdateDenied, targetTable: 'system_configurations', targetId: key, reason, after: { attemptedValue: value } });
      throw new ConfigNotEditableError(key);
    }
    const normalized = this.validateValue(key, value);
    return this.tx.run(async (m) => {
      const row = await this.repo.findByKey(key, m);
      if (!row) throw new ConfigKeyNotFoundError(key);
      const before = this.repo.toView(row);
      row.configValue = normalized;
      row.updatedBy = actor.accountId;
      row.updatedAt = this.clock.now();
      await this.validateCrossFieldConstraintsInTx(key, normalized, m);
      const saved = await this.repo.save(row, m);
      const after = this.repo.toView(saved);
      await this.audit.write({ actor: actorRef(actor), action: AuditAction.configUpdated, targetTable: 'system_configurations', targetId: key, reason, before: before as any, after: after as any }, m);
      return after;
    });
  }

  private async validateCrossFieldConstraintsInTx(key: string, normalized: string, m: any): Promise<void> {
    const get = async (k: string) => {
      if (k === key) return normalized;
      const row = await this.repo.findByKey(k, m);
      if (!row) throw new ConfigKeyNotFoundError(k);
      return row.configValue;
    };
    if (key === 'limits.single_payment.min' || key === 'limits.single_payment.max') {
      const min = Money.from(await get('limits.single_payment.min'));
      const max = Money.from(await get('limits.single_payment.max'));
      if (min.gt(max)) throw new InvalidConfigValueError('limits.single_payment.min must be <= limits.single_payment.max');
      if (min.isZero() || min.isNegative()) throw new InvalidConfigValueError('limits.single_payment.min must be positive');
    }
  }

  validateValue(key: string, raw: string): string {
    const value = raw.trim();
    if (MONEY_KEYS.has(key)) {
      let money: Money;
      try { money = Money.from(value); } catch { throw new InvalidConfigValueError(`Invalid money value for ${key}`); }
      if (money.isNegative()) throw new InvalidConfigValueError(`${key} must not be negative`);
      if (key.startsWith('limits.daily_') && money.isZero()) throw new InvalidConfigValueError(`${key} must be greater than zero`);
      if (key === 'limits.single_payment.max' && money.isZero()) throw new InvalidConfigValueError(`${key} must be greater than zero`);
      if (key === 'limits.single_payment.min' && money.isZero()) throw new InvalidConfigValueError(`${key} must be greater than zero`);
      if (key.includes('tier_threshold') && money.isZero()) throw new InvalidConfigValueError(`${key} must be greater than zero`);
      return money.toString();
    }
    if (PERCENT_KEYS.has(key)) {
      if (!/^\d+(\.\d{1,4})?$/.test(value)) throw new InvalidConfigValueError(`Invalid percent value for ${key}`);
      const num = Number(value);
      if (!(num > 0) || num > 100) throw new InvalidConfigValueError(`${key} must be > 0 and <= 100`);
      return value;
    }
    throw new InvalidConfigValueError(`Unsupported config key: ${key}`);
  }
}
