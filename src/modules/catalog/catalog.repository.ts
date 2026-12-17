import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { BillerView, Id, PromotionView } from '../../common/contracts/views';
import { BillerType, FeeStrategyType } from '../../common/contracts/enums';
import { BillerInputFieldEntity } from './entities/biller-input-field.entity';
import { BillerServiceEntity } from './entities/biller-service.entity';
import { BillerEntity } from './entities/biller.entity';
import { PromotionEntity } from './entities/promotion.entity';

export interface CreateBillerRecord {
  code: string;
  name: string;
  billerType: BillerType;
  feeStrategyType: FeeStrategyType;
  feeConfigJson: string | null;
  isActive: boolean;
}

export interface CreateServiceRecord {
  billerId: Id;
  code: string;
  name: string;
  serviceKind: BillerServiceEntity['serviceKind'];
  isActive: boolean;
}

@Injectable()
export class CatalogRepository {
  constructor(
    @InjectRepository(BillerEntity) private readonly billers: Repository<BillerEntity>,
    @InjectRepository(BillerServiceEntity) private readonly services: Repository<BillerServiceEntity>,
    @InjectRepository(BillerInputFieldEntity) private readonly fields: Repository<BillerInputFieldEntity>,
    @InjectRepository(PromotionEntity) private readonly promotions: Repository<PromotionEntity>,
  ) {}

  private billerRepo(m?: EntityManager) { return m ? m.getRepository(BillerEntity) : this.billers; }
  private serviceRepo(m?: EntityManager) { return m ? m.getRepository(BillerServiceEntity) : this.services; }
  private fieldRepo(m?: EntityManager) { return m ? m.getRepository(BillerInputFieldEntity) : this.fields; }
  private promoRepo(m?: EntityManager) { return m ? m.getRepository(PromotionEntity) : this.promotions; }

  async createBiller(input: CreateBillerRecord, m?: EntityManager): Promise<BillerEntity> {
    return this.billerRepo(m).save(this.billerRepo(m).create(input));
  }
  async findBillerById(id: Id, m?: EntityManager): Promise<BillerEntity | null> {
    return this.billerRepo(m).findOne({ where: { id } });
  }
  async findBillerByCode(code: string, m?: EntityManager): Promise<BillerEntity | null> {
    return this.billerRepo(m).findOne({ where: { code } });
  }
  async saveBiller(entity: BillerEntity, m?: EntityManager): Promise<BillerEntity> {
    return this.billerRepo(m).save(entity);
  }
  async listBillers(m?: EntityManager): Promise<BillerEntity[]> {
    return this.billerRepo(m).find({ order: { id: 'ASC' } });
  }

  async createService(input: CreateServiceRecord, m?: EntityManager): Promise<BillerServiceEntity> {
    return this.serviceRepo(m).save(this.serviceRepo(m).create(input));
  }
  async findServiceById(id: Id, m?: EntityManager): Promise<BillerServiceEntity | null> {
    return this.serviceRepo(m).findOne({ where: { id } });
  }
  async findServiceByBillerAndCode(billerId: Id, code: string, m?: EntityManager): Promise<BillerServiceEntity | null> {
    return this.serviceRepo(m).findOne({ where: { billerId, code } });
  }
  async listServicesByBiller(billerId: Id, m?: EntityManager): Promise<BillerServiceEntity[]> {
    return this.serviceRepo(m).find({ where: { billerId }, order: { id: 'ASC' } });
  }
  async saveService(entity: BillerServiceEntity, m?: EntityManager): Promise<BillerServiceEntity> {
    return this.serviceRepo(m).save(entity);
  }

  async listFieldsByService(serviceId: Id, m?: EntityManager): Promise<BillerInputFieldEntity[]> {
    return this.fieldRepo(m).find({ where: { serviceId }, order: { displayOrder: 'ASC', id: 'ASC' } });
  }
  async replaceFields(serviceId: Id, fields: Array<Omit<BillerInputFieldEntity, 'id' | 'service'>>, m: EntityManager): Promise<BillerInputFieldEntity[]> {
    const repo = m.getRepository(BillerInputFieldEntity);
    await repo.delete({ serviceId });
    const created = repo.create(fields);
    return repo.save(created);
  }

  async createPromotion(input: Omit<PromotionEntity, 'id' | 'createdAt'>, m?: EntityManager): Promise<PromotionEntity> {
    return this.promoRepo(m).save(this.promoRepo(m).create(input));
  }
  async findPromotionById(id: Id, m?: EntityManager): Promise<PromotionEntity | null> {
    return this.promoRepo(m).findOne({ where: { id } });
  }
  async savePromotion(entity: PromotionEntity, m?: EntityManager): Promise<PromotionEntity> {
    return this.promoRepo(m).save(entity);
  }
  async listPromotions(m?: EntityManager): Promise<PromotionEntity[]> {
    return this.promoRepo(m).find({ order: { id: 'DESC' } });
  }
  async findOverlappingPromotion(
    billerId: Id,
    startDate: string,
    endDate: string,
    excludeId: Id | null,
    m: EntityManager,
  ): Promise<PromotionEntity | null> {
    const qb = m.getRepository(PromotionEntity)
      .createQueryBuilder('p')
      .where('p.biller_id = :billerId', { billerId })
      .andWhere('p.is_active = true')
      .andWhere('p.start_date <= :endDate', { endDate })
      .andWhere(':startDate <= p.end_date', { startDate });
    if (excludeId) qb.andWhere('p.id <> :excludeId', { excludeId });
    return qb.getOne();
  }
  async hasActivePromotion(billerId: Id, date: string, m?: EntityManager): Promise<boolean> {
    const repo = this.promoRepo(m);
    const count = await repo.createQueryBuilder('p')
      .where('p.biller_id = :billerId', { billerId })
      .andWhere('p.is_active = true')
      .andWhere('p.start_date <= :date', { date })
      .andWhere('p.end_date >= :date', { date })
      .getCount();
    return count > 0;
  }

  async lockBillerById(id: Id, m: EntityManager): Promise<BillerEntity | null> {
    return m.getRepository(BillerEntity)
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .where('b.id = :id', { id })
      .getOne();
  }

  toBillerView(biller: BillerEntity, services: BillerServiceEntity[], fieldsByService: Map<string, BillerInputFieldEntity[]>): BillerView {
    return {
      id: biller.id,
      code: biller.code,
      name: biller.name,
      billerType: biller.billerType,
      feeStrategyType: biller.feeStrategyType,
      feeConfig: biller.feeConfigJson ? JSON.parse(biller.feeConfigJson) : null,
      isActive: biller.isActive,
      createdAt: biller.createdAt,
      updatedAt: biller.updatedAt,
      services: services.map((s) => ({
        id: s.id,
        billerId: s.billerId,
        code: s.code,
        name: s.name,
        serviceKind: s.serviceKind,
        isActive: s.isActive,
        inputFields: (fieldsByService.get(s.id) ?? []).map((f) => ({
          id: f.id, serviceId: f.serviceId, name: f.fieldName, label: f.label,
          dataType: f.dataType, required: f.isRequired, validationRegex: f.validationRegex, displayOrder: f.displayOrder,
        })),
      })),
    };
  }

  toPromotionView(entity: PromotionEntity): PromotionView {
    return { id: entity.id, billerId: entity.billerId, startDate: entity.startDate, endDate: entity.endDate, isActive: entity.isActive, createdBy: entity.createdBy, createdAt: entity.createdAt };
  }
}

