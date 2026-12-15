import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BillerEntity } from './biller.entity';
import { AccountEntity } from '../../accounts/entities/account.entity';

@Entity('promotions')
export class PromotionEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'biller_id', type: 'bigint' })
  billerId!: string;

  @ManyToOne(() => BillerEntity, (biller) => biller.promotions)
  @JoinColumn({ name: 'biller_id' })
  biller!: BillerEntity;

  @Column({ name: 'start_date', type: 'date' })
  startDate!: string;

  @Column({ name: 'end_date', type: 'date' })
  endDate!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'created_by', type: 'bigint' })
  createdBy!: string;

  @ManyToOne(() => AccountEntity)
  @JoinColumn({ name: 'created_by' })
  creator!: AccountEntity;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
