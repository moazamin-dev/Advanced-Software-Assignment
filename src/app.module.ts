import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import appConfig from './config/app.config';
import { envValidationSchema } from './config/env.validation';
import { BillingModule } from './modules/billing/billing.module';
import { AccountEntity } from './modules/accounts/entities/account.entity';
import { BillerEntity } from './modules/billing/entities/biller.entity';
import { BillerInputFieldEntity } from './modules/billing/entities/biller-input-field.entity';
import { PromotionEntity } from './modules/billing/entities/promotion.entity';
import { BillQuoteEntity } from './modules/billing/entities/bill-quote.entity';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [appConfig],
      validationSchema: envValidationSchema,
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('database.host'),
        port: config.get<number>('database.port'),
        username: config.get<string>('database.username'),
        password: config.get<string>('database.password'),
        database: config.get<string>('database.name'),
        entities: [AccountEntity, BillerEntity, BillerInputFieldEntity, PromotionEntity, BillQuoteEntity],
        synchronize: false,
      }),
    }),
    BillingModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

