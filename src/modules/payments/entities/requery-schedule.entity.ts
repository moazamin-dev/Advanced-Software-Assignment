import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type RequeryScheduleStatus = 'PENDING' | 'CANCELLED' | 'EXECUTED';

@Entity('requery_schedules')
export class RequeryScheduleEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'payment_id', type: 'bigint' })
  paymentId!: string;

  @Column({ name: 'attempt_number', type: 'int' })
  attemptNumber!: 1 | 2 | 3;

  @Column({ name: 'scheduled_at', type: 'timestamp' })
  scheduledAt!: Date;

  @Column({ type: 'varchar', length: 20 })
  status!: RequeryScheduleStatus;

  @Column({ name: 'executed_at', type: 'timestamp', nullable: true })
  executedAt!: Date | null;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;

  @Column({ name: 'result_outcome', type: 'varchar', length: 20, nullable: true })
  resultOutcome!: string | null;
}
