import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { AccountStatus, Role, VerificationLevel } from '../../../common/contracts/enums';

@Entity({ name: 'accounts' })
export class AccountEntity {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id!: string;

  @Column({ name: 'mobile_number', type: 'varchar', length: 20, unique: true })
  mobileNumber!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 120 })
  fullName!: string;

  @Column({ name: 'role', type: 'varchar', length: 20 })
  role!: Role;

  @Column({ name: 'verification_level', type: 'varchar', length: 10 })
  verificationLevel!: VerificationLevel;

  @Column({ name: 'status', type: 'varchar', length: 20 })
  status!: AccountStatus;

  @Column({ name: 'blocked_until', type: 'timestamptz', nullable: true })
  blockedUntil!: Date | null;

  @Column({ name: 'block_reason', type: 'varchar', length: 255, nullable: true })
  blockReason!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
