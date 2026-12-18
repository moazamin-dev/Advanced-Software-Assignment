import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type SettlementFileStatus = 'RECEIVED' | 'PROCESSED' | 'INVALID' | 'DUPLICATE';

@Entity('settlement_files')
export class SettlementFileEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'biller_id', type: 'bigint', nullable: true })
  billerId!: string | null;

  @Column({ name: 'biller_code', type: 'varchar', length: 30 })
  billerCode!: string;

  @Column({ name: 'file_hash', type: 'varchar', length: 128, unique: true })
  fileHash!: string;

  @Column({ name: 'business_date', type: 'date', nullable: true })
  businessDate!: string | null;

  @Column({ type: 'varchar', length: 20 })
  status!: SettlementFileStatus;

  @Column({ name: 'raw_payload', type: 'text', nullable: true })
  rawPayload!: string | null;

  @CreateDateColumn({ name: 'received_at', type: 'timestamptz' })
  receivedAt!: Date;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt!: Date | null;

  @Column({ type: 'boolean', default: false })
  duplicate!: boolean;

  @Column({ name: 'result_summary_json', type: 'text', nullable: true })
  resultSummaryJson!: string | null;
}
