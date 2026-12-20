import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type VerificationRequestStatus = 'PENDING' | 'APPROVED' | 'DECLINED';

/** Customer-initiated Basic -> Verified request, decided by an admin. */
@Entity({ name: 'verification_requests' })
export class VerificationRequestEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'account_id', type: 'bigint' })
  accountId!: string;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status!: VerificationRequestStatus;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'requested_at', type: 'timestamptz' })
  requestedAt!: Date;

  @Column({ name: 'decided_by', type: 'bigint', nullable: true })
  decidedBy!: string | null;

  @Column({ name: 'decided_at', type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ name: 'decision_reason', type: 'varchar', length: 255, nullable: true })
  decisionReason!: string | null;
}
