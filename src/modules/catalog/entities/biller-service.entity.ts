import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BillerServiceKind } from '../../../common/contracts/enums';
import { BillerInputFieldEntity } from './biller-input-field.entity';
import { BillerEntity } from './biller.entity';

@Entity({ name: 'biller_services' })
export class BillerServiceEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'biller_id', type: 'bigint' })
  billerId!: string;

  @ManyToOne(() => BillerEntity, (biller) => biller.services, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'biller_id' })
  biller?: BillerEntity;

  @Column({ name: 'code', type: 'varchar', length: 50 })
  code!: string;

  @Column({ name: 'name', type: 'varchar', length: 120 })
  name!: string;

  @Column({ name: 'service_kind', type: 'varchar', length: 30 })
  serviceKind!: BillerServiceKind;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany(() => BillerInputFieldEntity, (field) => field.service)
  inputFields?: BillerInputFieldEntity[];
}
