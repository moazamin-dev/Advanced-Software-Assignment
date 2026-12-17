import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { LedgerBucket, LedgerEntryType } from '../../common/contracts/enums';
import { LedgerRepository, NewLedgerEntry } from '../../common/contracts/repositories';
import { Id, LedgerEntryView } from '../../common/contracts/views';
import { Money } from '../../common/money/money';
import { LedgerEntryEntity } from './entities/ledger-entry.entity';

@Injectable()
export class TypeOrmLedgerRepository implements LedgerRepository {
  constructor(
    @InjectRepository(LedgerEntryEntity)
    private readonly repo: Repository<LedgerEntryEntity>,
  ) {}

  async insertMany(
    entries: NewLedgerEntry[],
    manager: EntityManager,
  ): Promise<LedgerEntryView[]> {
    const repository = manager.getRepository(LedgerEntryEntity);
    const created = entries.map((entry) =>
      repository.create({
        walletId: entry.walletId,
        entryType: entry.type,
        bucket: entry.bucket,
        amount: Money.from(entry.amount).toString(),
        currency: entry.currency,
        referenceCode: entry.reference,
        idempotencyKey: entry.idempotencyKey,
      }),
    );
    const saved = await repository.save(created);
    return saved.map((row) => this.toView(row));
  }

  async findByIdempotencyKey(
    key: string,
    walletId: Id,
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]> {
    const repository = manager ? manager.getRepository(LedgerEntryEntity) : this.repo;
    const rows = await repository.find({
      where: { idempotencyKey: key, walletId },
      order: { id: 'ASC' },
    });
    return rows.map((row) => this.toView(row));
  }

  async listByWallet(
    walletId: Id,
    limit: number,
    offset: number,
    manager?: EntityManager,
  ): Promise<LedgerEntryView[]> {
    const repository = manager ? manager.getRepository(LedgerEntryEntity) : this.repo;
    const rows = await repository.find({
      where: { walletId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
      skip: offset,
    });
    return rows.map((row) => this.toView(row));
  }

  async listByReference(reference: string, manager?: EntityManager): Promise<LedgerEntryView[]> {
    const repository = manager ? manager.getRepository(LedgerEntryEntity) : this.repo;
    const rows = await repository.find({
      where: { referenceCode: reference },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.map((row) => this.toView(row));
  }

  async sumByBucket(
    walletId: Id,
    manager?: EntityManager,
  ): Promise<Record<LedgerBucket, string>> {
    const repository = manager ? manager.getRepository(LedgerEntryEntity) : this.repo;
    const rows = await repository
      .createQueryBuilder('l')
      .select('l.bucket', 'bucket')
      .addSelect('COALESCE(SUM(l.amount), 0)', 'total')
      .where('l.wallet_id = :walletId', { walletId })
      .groupBy('l.bucket')
      .getRawMany<{ bucket: LedgerBucket; total: string }>();

    const totals: Record<LedgerBucket, string> = {
      [LedgerBucket.AVAILABLE]: '0.00',
      [LedgerBucket.HELD]: '0.00',
    };
    for (const row of rows) {
      totals[row.bucket] = Money.from(row.total).toString();
    }
    return totals;
  }

  async sumTopUpsInRange(
    walletId: Id,
    fromUtc: Date,
    toUtc: Date,
    manager?: EntityManager,
  ): Promise<string> {
    const repository = manager ? manager.getRepository(LedgerEntryEntity) : this.repo;
    const row = await repository
      .createQueryBuilder('l')
      .select('COALESCE(SUM(l.amount), 0)', 'total')
      .where('l.wallet_id = :walletId', { walletId })
      .andWhere('l.entry_type = :entryType', { entryType: LedgerEntryType.TOP_UP })
      .andWhere('l.amount > 0')
      .andWhere('l.created_at >= :fromUtc', { fromUtc })
      .andWhere('l.created_at < :toUtc', { toUtc })
      .getRawOne<{ total: string }>();

    return Money.from(row?.total ?? '0.00').toString();
  }

  private toView(entity: LedgerEntryEntity): LedgerEntryView {
    const amount = Money.from(entity.amount);
    return {
      id: entity.id,
      walletId: entity.walletId,
      type: entity.entryType,
      bucket: entity.bucket,
      amount: amount.toString(),
      direction: amount.isNegative() ? 'DEBIT' : 'CREDIT',
      currency: entity.currency,
      reference: entity.referenceCode,
      createdAt: entity.createdAt,
    };
  }
}
