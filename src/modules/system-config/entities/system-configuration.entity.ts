import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'system_configurations' })
export class SystemConfigurationEntity {
  @PrimaryColumn({ name: 'config_key', type: 'varchar', length: 100 })
  configKey!: string;

  @Column({ name: 'config_value', type: 'varchar', length: 255 })
  configValue!: string;

  @Column({ name: 'is_runtime_editable', type: 'boolean', default: true })
  isRuntimeEditable!: boolean;

  @Column({ name: 'updated_by', type: 'bigint', nullable: true })
  updatedBy!: string | null;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
