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
  PASSWORD_HASHER,
  TRANSACTION_RUNNER,
} from '../../common/contracts/tokens';
import { AppConfig, configuration } from '../../config/configuration';
import { AccountsModule } from '../accounts/accounts.module';
import { AccountsService } from '../accounts/accounts.service';
import { AuditModule } from '../audit/audit.module';
import { WalletsModule } from '../wallets/wallets.module';
import { WalletsService } from '../wallets/wallets.service';
import { AdminAccountsController } from './admin-accounts.controller';
import { AuthController } from './auth.controller';
import { JwtAuthGuard, RolesGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { AuthCredentialEntity } from './entities/auth-credential.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { ScryptPasswordHasher } from './password-hasher';
import { TokenService } from './token.service';
import { TypeOrmAuthRepository } from './typeorm-auth.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuthCredentialEntity, RefreshTokenEntity]),
    JwtModule.register({}),
    AccountsModule,
    WalletsModule,
    AuditModule,
  ],
  controllers: [AuthController, AdminAccountsController],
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
