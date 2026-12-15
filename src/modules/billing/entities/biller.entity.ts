import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BillerInputFieldEntity } from './biller-input-field.entity';
import { PromotionEntity } from './promotion.entity';
import { BillQuoteEntity } from './bill-quote.entity';

@Entity('billers')
export class BillerEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'varchar', length: 30, unique: true })
  code!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ name: 'biller_type', type: 'varchar', length: 10 })
  billerType!: string;

  @Column({ name: 'fee_strategy_type', type: 'varchar', length: 20 })
  feeStrategyType!: string;

  @Column({ name: 'fee_config_json', type: 'text', nullable: true })
  feeConfigJson!: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp', nullable: true })
  updatedAt!: Date | null;

  @OneToMany(() => BillerInputFieldEntity, (field) => field.biller)
  inputFields!: BillerInputFieldEntity[];

  @OneToMany(() => PromotionEntity, (promo) => promo.biller)
  promotions!: PromotionEntity[];

  @OneToMany(() => BillQuoteEntity, (quote) => quote.biller)
  quotes!: BillQuoteEntity[];
}
