import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BillerType, FeeStrategyType } from '../../../common/contracts/enums';
import { BillerServiceEntity } from './biller-service.entity';

@Entity({ name: 'billers' })
export class BillerEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'code', type: 'varchar', length: 30, unique: true })
  code!: string;

  @Column({ name: 'name', type: 'varchar', length: 120 })
  name!: string;

  @Column({ name: 'biller_type', type: 'varchar', length: 10 })
  billerType!: BillerType;

  @Column({ name: 'fee_strategy_type', type: 'varchar', length: 20 })
  feeStrategyType!: FeeStrategyType;

  @Column({ name: 'fee_config_json', type: 'text', nullable: true })
  feeConfigJson!: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => BillerServiceEntity, (service) => service.biller)
  services?: BillerServiceEntity[];

  /**
   * Legacy Issue #27 read shape retained for BillingService/tests.
   * Runtime DB reads use `services[].inputFields` from the catalog schema.
   */
  inputFields!: Array<{
    id: string;
    billerId?: string;
    serviceId?: string;
    fieldName: string;
    label: string;
    dataType: string;
    isRequired: boolean;
    validationRegex: string | null;
    displayOrder: number;
  }>;
}
