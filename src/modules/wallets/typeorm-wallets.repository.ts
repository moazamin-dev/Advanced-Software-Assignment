import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { WalletsRepository } from '../../common/contracts/repositories';
import { Id, WalletView } from '../../common/contracts/views';
import { WalletEntity } from './entities/wallet.entity';

@Injectable()
export class TypeOrmWalletsRepository implements WalletsRepository {
  constructor(
    @InjectRepository(WalletEntity)
    private readonly repo: Repository<WalletEntity>,
  ) {}

  async insert(
    input: { accountId: Id; currency: 'EGP' },
    manager?: EntityManager,
  ): Promise<WalletView> {
    const repository = manager ? manager.getRepository(WalletEntity) : this.repo;
    const entity = repository.create({
      accountId: input.accountId,
      currency: input.currency,
    });
    const saved = await repository.save(entity);
    return this.toView(saved);
  }

  async findById(id: Id, manager?: EntityManager): Promise<WalletView | null> {
    const repository = manager ? manager.getRepository(WalletEntity) : this.repo;
    const entity = await repository.findOne({ where: { id } });
    return entity ? this.toView(entity) : null;
  }

  async findByAccountId(accountId: Id, manager?: EntityManager): Promise<WalletView | null> {
    const repository = manager ? manager.getRepository(WalletEntity) : this.repo;
    const entity = await repository.findOne({ where: { accountId } });
    return entity ? this.toView(entity) : null;
  }

  private toView(entity: WalletEntity): WalletView {
    return {
      id: entity.id,
      accountId: entity.accountId,
      currency: entity.currency,
      createdAt: entity.createdAt,
    };
  }
}
