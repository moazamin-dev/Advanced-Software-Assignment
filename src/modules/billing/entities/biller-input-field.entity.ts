import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { BillerEntity } from './biller.entity';

@Entity('biller_input_fields')
export class BillerInputFieldEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'biller_id', type: 'bigint' })
  billerId!: string;

  @ManyToOne(() => BillerEntity, (biller) => biller.inputFields, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'biller_id' })
  biller!: BillerEntity;

  @Column({ name: 'field_name', type: 'varchar', length: 50 })
  fieldName!: string;

  @Column({ type: 'varchar', length: 120 })
  label!: string;

  @Column({ name: 'data_type', type: 'varchar', length: 20 })
  dataType!: string;

  @Column({ name: 'is_required', type: 'boolean', default: true })
  isRequired!: boolean;

  @Column({ name: 'validation_regex', type: 'varchar', length: 255, nullable: true })
  validationRegex!: string | null;

  @Column({ name: 'display_order', type: 'int' })
  displayOrder!: number;
}
