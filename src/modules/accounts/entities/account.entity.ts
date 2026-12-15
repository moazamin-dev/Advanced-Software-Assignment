import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('accounts')
export class AccountEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'mobile_number', type: 'varchar', length: 20, unique: true })
  mobileNumber!: string;

  @Column({ name: 'full_name', type: 'varchar', length: 120 })
  fullName!: string;

  @Column({ type: 'varchar', length: 20 })
  role!: string;

  @Column({ name: 'verification_level', type: 'varchar', length: 10 })
  verificationLevel!: string;

  @Column({ type: 'varchar', length: 20 })
  status!: string;

  @Column({ name: 'blocked_until', type: 'timestamp', nullable: true })
  blockedUntil!: Date | null;

  @Column({ name: 'block_reason', type: 'varchar', length: 255, nullable: true })
  blockReason!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;
}
