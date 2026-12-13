import { Inject, Injectable } from '@nestjs/common';
import { randomInt } from 'crypto';
import type { EntityManager } from 'typeorm';
import type { ClockPort } from '../../common/contracts/ports';
import type { AuthRepository } from '../../common/contracts/repositories';
import {
  AUTH_REPOSITORY,
  CLOCK_PORT,
  OTP_DELIVERY,
  PASSWORD_HASHER,
} from '../../common/contracts/tokens';
import {
  OtpAttemptsExceededError,
  OtpExpiredError,
  OtpInvalidError,
  OtpResendTooSoonError,
} from '../../common/errors/errors';
import { AppConfig } from '../../config/configuration';
import { OTP_PURPOSE_REGISTRATION } from './auth.constants';
import type { PasswordHasher } from './password-hasher';

export interface OtpDeliveryPort {
  send(mobile: string, code: string, purpose: string): Promise<void>;
}

@Injectable()
export class NoopOtpDelivery implements OtpDeliveryPort {
  async send(): Promise<void> {
    return;
  }
}

@Injectable()
export class OtpService {
  constructor(
    @Inject(AUTH_REPOSITORY)
    private readonly otpRepo: AuthRepository,
    @Inject(PASSWORD_HASHER)
    private readonly hasher: PasswordHasher,
    @Inject(OTP_DELIVERY)
    private readonly delivery: OtpDeliveryPort,
    @Inject(CLOCK_PORT)
    private readonly clock: ClockPort,
    private readonly cfg: AppConfig['auth'],
  ) {}

  async requestRegistrationOtp(
    mobile: string,
  ): Promise<{ expiresAt: Date; resendAfterSeconds: number }> {
    const now = this.clock.now();
    const active = await this.otpRepo.findActiveOtp(mobile, OTP_PURPOSE_REGISTRATION);

    if (active) {
      const elapsedSeconds = Math.floor((now.getTime() - active.createdAt.getTime()) / 1000);
      if (elapsedSeconds < this.cfg.otpResendSeconds) {
        throw new OtpResendTooSoonError(this.cfg.otpResendSeconds - elapsedSeconds);
      }
      await this.otpRepo.invalidateOtps(mobile, OTP_PURPOSE_REGISTRATION);
    }

    const code = this.generateCode();
    const codeHash = await this.hasher.hash(code);
    const expiresAt = new Date(now.getTime() + this.cfg.otpTtlSeconds * 1000);

    await this.otpRepo.insertOtp({
      mobile,
      purpose: OTP_PURPOSE_REGISTRATION,
      codeHash,
      expiresAt,
      maxAttempts: this.cfg.otpMaxAttempts,
    });

    await this.delivery.send(mobile, code, OTP_PURPOSE_REGISTRATION);

    return {
      expiresAt,
      resendAfterSeconds: this.cfg.otpResendSeconds,
    };
  }

  async verify(mobile: string, code: string, purpose: string): Promise<string> {
    const now = this.clock.now();
    const active = await this.otpRepo.findActiveOtp(mobile, purpose);
    if (!active) {
      throw new OtpInvalidError();
    }

    if (active.expiresAt.getTime() <= now.getTime()) {
      throw new OtpExpiredError();
    }

    if (active.attemptCount >= this.cfg.otpMaxAttempts) {
      throw new OtpAttemptsExceededError();
    }

    const valid = await this.hasher.verify(code, active.codeHash);
    if (!valid) {
      const nextAttempts = await this.otpRepo.incrementOtpAttempts(active.id);
      if (nextAttempts > this.cfg.otpMaxAttempts) {
        throw new OtpAttemptsExceededError();
      }
      throw new OtpInvalidError();
    }

    return active.id;
  }

  async consume(id: string, manager?: EntityManager): Promise<void> {
    const consumed = await this.otpRepo.consumeOtp(id, this.clock.now(), manager);
    if (!consumed) {
      throw new OtpInvalidError();
    }
  }

  async verifyAndConsume(
    mobile: string,
    code: string,
    purpose: string,
    manager?: EntityManager,
  ): Promise<void> {
    const id = await this.verify(mobile, code, purpose);
    await this.consume(id, manager);
  }

  private generateCode(): string {
    const min = Math.pow(10, this.cfg.otpLength - 1);
    const max = Math.pow(10, this.cfg.otpLength);
    return String(randomInt(min, max));
  }
}
