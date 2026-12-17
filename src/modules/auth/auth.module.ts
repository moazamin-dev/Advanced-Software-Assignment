import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemClock } from '../../common/clock/clock';
import type { AccountQueryPort, AuditWriter, TransactionRunner } from '../../common/contracts/ports';
import {
  ACCOUNT_QUERY_PORT,
  AUDIT_WRITER,
  AUTH_REPOSITORY,
  CLOCK_PORT,
  OTP_DELIVERY,
  PASSWORD_HASHER,
  TRANSACTION_RUNNER,
} from '../../common/contracts/tokens';
import { AppConfig, configuration } from '../../config/configuration';
import { AccountsModule } from '../accounts/accounts.module';
import { AccountsService } from '../accounts/accounts.service';
import { AuditModule } from '../audit/audit.module';
import { WalletsModule } from '../wallets/wallets.module';
import { WalletsService } from '../wallets/wallets.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { AuthCredentialEntity } from './entities/auth-credential.entity';
import { OtpChallengeEntity } from './entities/otp-challenge.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { NoopOtpDelivery, OtpService } from './otp.service';
import { ScryptPasswordHasher } from './password-hasher';
import { TokenService } from './token.service';
import { TypeOrmAuthRepository } from './typeorm-auth.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuthCredentialEntity, RefreshTokenEntity, OtpChallengeEntity]),
    JwtModule.register({}),
    AccountsModule,
    WalletsModule,
    AuditModule,
  ],
  controllers: [AuthController],
  providers: [
    SystemClock,
    {
      provide: CLOCK_PORT,
      useExisting: SystemClock,
    },
    TypeOrmAuthRepository,
    {
      provide: AUTH_REPOSITORY,
      useExisting: TypeOrmAuthRepository,
    },
    {
      provide: PASSWORD_HASHER,
      // ScryptPasswordHasher's constructor takes optional plain params, not
      // injectable providers; construct it explicitly with its defaults.
      useFactory: () => new ScryptPasswordHasher(),
    },
    {
      provide: OTP_DELIVERY,
      useClass: NoopOtpDelivery,
    },
    {
      provide: OtpService,
      inject: [AUTH_REPOSITORY, PASSWORD_HASHER, OTP_DELIVERY, CLOCK_PORT, ConfigService],
      useFactory: (
        repo: TypeOrmAuthRepository,
        hasher: ScryptPasswordHasher,
        delivery: NoopOtpDelivery,
        clock: SystemClock,
        configService: ConfigService,
      ) => {
        const authCfg = configService.get<AppConfig['auth']>('auth') ?? configuration().auth;
        return new OtpService(repo, hasher, delivery, clock, authCfg);
      },
    },
    {
      provide: TokenService,
      inject: [JwtService, AUTH_REPOSITORY, ACCOUNT_QUERY_PORT, CLOCK_PORT, ConfigService],
      useFactory: (
        jwt: JwtService,
        repo: TypeOrmAuthRepository,
        accounts: AccountQueryPort,
        clock: SystemClock,
        configService: ConfigService,
      ) => {
        const jwtCfg = configService.get<AppConfig['jwt']>('jwt') ?? configuration().jwt;
        return new TokenService(jwt, repo, accounts, clock, jwtCfg);
      },
    },
    {
      provide: AuthService,
      inject: [
        AccountsService,
        WalletsService,
        AUTH_REPOSITORY,
        OtpService,
        TokenService,
        PASSWORD_HASHER,
        AUDIT_WRITER,
        TRANSACTION_RUNNER,
        CLOCK_PORT,
      ],
      useFactory: (
        accounts: AccountsService,
        wallets: WalletsService,
        authRepo: TypeOrmAuthRepository,
        otp: OtpService,
        tokens: TokenService,
        hasher: ScryptPasswordHasher,
        audit: AuditWriter,
        tx: TransactionRunner,
        clock: SystemClock,
      ) =>
        new AuthService(
          accounts,
          wallets,
          authRepo,
          otp,
          tokens,
          hasher,
          audit,
          tx,
          clock,
        ),
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
