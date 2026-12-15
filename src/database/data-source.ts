import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { AccountEntity } from '../modules/accounts/entities/account.entity';
import { BillerEntity } from '../modules/billing/entities/biller.entity';
import { BillerInputFieldEntity } from '../modules/billing/entities/biller-input-field.entity';
import { PromotionEntity } from '../modules/billing/entities/promotion.entity';
import { BillQuoteEntity } from '../modules/billing/entities/bill-quote.entity';
import { InitBillingSchema1710000000000 } from './migrations/1710000000000-InitBillingSchema';

dotenv.config();

export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USER ?? 'paylink',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'paylink',
  entities: [AccountEntity, BillerEntity, BillerInputFieldEntity, PromotionEntity, BillQuoteEntity],
  migrations: [InitBillingSchema1710000000000],
  synchronize: false,
});
