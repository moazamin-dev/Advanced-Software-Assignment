import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type ReconciliationDiscrepancyStatus = 'OPEN' | 'RESOLVED';

@Entity('reconciliation_discrepancies')
export class ReconciliationDiscrepancyEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'settlement_file_id', type: 'bigint', nullable: true })
  settlementFileId!: string | null;

  @Column({ name: 'payment_ref', type: 'varchar', length: 64, nullable: true })
  paymentRef!: string | null;

  @Column({ name: 'biller_code', type: 'varchar', length: 30 })
  billerCode!: string;

  @Column({ name: 'biller_reference', type: 'varchar', length: 100, nullable: true })
  billerReference!: string | null;

  @Column({ type: 'varchar', length: 100 })
  reason!: string;

  @Column({ name: 'details_json', type: 'text', nullable: true })
  detailsJson!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'OPEN' })
  status!: ReconciliationDiscrepancyStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
