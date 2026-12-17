import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, QueryFailedError, Repository } from 'typeorm';
import { AccountStatus, VerificationLevel } from '../../common/contracts/enums';
import { AccountsRepository, NewAccount } from '../../common/contracts/repositories';
import { AccountView, Id } from '../../common/contracts/views';
import { DuplicateMobileError } from '../../common/errors/errors';
import { AccountEntity } from './entities/account.entity';

@Injectable()
export class TypeOrmAccountsRepository implements AccountsRepository {
  constructor(
    @InjectRepository(AccountEntity)
    private readonly repo: Repository<AccountEntity>,
  ) {}

  async insert(input: NewAccount, manager?: EntityManager): Promise<AccountView> {
    const repository = manager ? manager.getRepository(AccountEntity) : this.repo;
    try {
      const entity = repository.create({
        mobileNumber: input.mobile,
        fullName: input.fullName,
        role: input.role,
        verificationLevel: input.verificationLevel,
        status: input.status,
        blockedUntil: null,
        blockReason: null,
      });
      const saved = await repository.save(entity);
      return this.toView(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DuplicateMobileError();
      }
      throw error;
    }
  }

  async findById(id: Id, manager?: EntityManager): Promise<AccountView | null> {
    const repository = manager ? manager.getRepository(AccountEntity) : this.repo;
    const entity = await repository.findOne({ where: { id } });
    return entity ? this.toView(entity) : null;
  }

  async findByMobile(mobile: string, manager?: EntityManager): Promise<AccountView | null> {
    const repository = manager ? manager.getRepository(AccountEntity) : this.repo;
    const entity = await repository.findOne({ where: { mobileNumber: mobile } });
    return entity ? this.toView(entity) : null;
  }

  async updateVerification(
    id: Id,
    level: VerificationLevel,
    manager?: EntityManager,
  ): Promise<AccountView> {
    const repository = manager ? manager.getRepository(AccountEntity) : this.repo;
    await repository.update({ id }, { verificationLevel: level });
    const updated = await repository.findOneOrFail({ where: { id } });
    return this.toView(updated);
  }

  async updateStatus(
    id: Id,
    status: AccountStatus,
    block: { until: Date | null; reason: string | null },
    manager?: EntityManager,
  ): Promise<AccountView> {
    const repository = manager ? manager.getRepository(AccountEntity) : this.repo;
    await repository.update(
      { id },
      {
        status,
        blockedUntil: block.until,
        blockReason: block.reason,
      },
    );
    const updated = await repository.findOneOrFail({ where: { id } });
    return this.toView(updated);
  }

  private toView(entity: AccountEntity): AccountView {
    return {
      id: entity.id,
      mobile: entity.mobileNumber,
      fullName: entity.fullName,
      role: entity.role,
      verificationLevel: entity.verificationLevel,
      status: entity.status,
      blockedUntil: entity.blockedUntil,
      blockReason: entity.blockReason,
      createdAt: entity.createdAt,
    };
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (error instanceof QueryFailedError) {
    const driverError = error.driverError as { code?: string } | undefined;
    return driverError?.code === '23505';
  }
  return false;
}
