import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TRANSACTION_RUNNER } from '../common/contracts/tokens';
import { AppConfig, configuration } from '../config/configuration';
import { SerializableTransactionRunner } from './transaction-runner';
import { buildTypeOrmOptions } from './typeorm.config';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const appConfig: AppConfig = {
          ...configuration(),
          port: configService.get<number>('port') ?? configuration().port,
          db: configService.get<AppConfig['db']>('db') ?? configuration().db,
          jwt: configService.get<AppConfig['jwt']>('jwt') ?? configuration().jwt,
          auth: configService.get<AppConfig['auth']>('auth') ?? configuration().auth,
          topups: configService.get<AppConfig['topups']>('topups') ?? configuration().topups,
          timezone: configService.get<string>('timezone') ?? configuration().timezone,
          bootstrapAdmin:
            configService.get<AppConfig['bootstrapAdmin']>('bootstrapAdmin') ??
            configuration().bootstrapAdmin,
        };
        return buildTypeOrmOptions(appConfig);
      },
    }),
  ],
  providers: [
    {
      provide: TRANSACTION_RUNNER,
      inject: [DataSource],
      useFactory: (dataSource: DataSource) => new SerializableTransactionRunner(dataSource),
    },
  ],
  exports: [TypeOrmModule, TRANSACTION_RUNNER],
})
export class DatabaseModule {}
