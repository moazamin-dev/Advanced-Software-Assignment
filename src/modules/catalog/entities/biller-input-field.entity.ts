import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { InputFieldDataType } from '../../../common/contracts/enums';
import { BillerServiceEntity } from './biller-service.entity';

@Entity({ name: 'biller_input_fields' })
export class BillerInputFieldEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'service_id', type: 'bigint' })
  serviceId!: string;

  @ManyToOne(() => BillerServiceEntity, (service) => service.inputFields, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'service_id' })
  service?: BillerServiceEntity;

  @Column({ name: 'field_name', type: 'varchar', length: 50 })
  fieldName!: string;

  @Column({ name: 'label', type: 'varchar', length: 120 })
  label!: string;

  @Column({ name: 'data_type', type: 'varchar', length: 20 })
  dataType!: InputFieldDataType;

  @Column({ name: 'is_required', type: 'boolean', default: true })
  isRequired!: boolean;

  @Column({ name: 'validation_regex', type: 'varchar', length: 255, nullable: true })
  validationRegex!: string | null;

  @Column({ name: 'display_order', type: 'int', default: 0 })
  displayOrder!: number;
}
