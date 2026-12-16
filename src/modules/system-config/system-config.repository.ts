import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { RuntimeConfigEntryView } from '../../common/contracts/views';
import { SystemConfigurationEntity } from './entities/system-configuration.entity';

@Injectable()
export class SystemConfigRepository {
  constructor(
    @InjectRepository(SystemConfigurationEntity)
    private readonly repo: Repository<SystemConfigurationEntity>,
  ) {}

  private r(m?: EntityManager) { return m ? m.getRepository(SystemConfigurationEntity) : this.repo; }

  async findByKey(key: string, m?: EntityManager): Promise<SystemConfigurationEntity | null> {
    return this.r(m).findOne({ where: { configKey: key } });
  }

  async list(m?: EntityManager): Promise<SystemConfigurationEntity[]> {
    return this.r(m).find({ order: { configKey: 'ASC' } });
  }

  async save(entity: SystemConfigurationEntity, m?: EntityManager): Promise<SystemConfigurationEntity> {
    return this.r(m).save(entity);
  }

  toView(e: SystemConfigurationEntity): RuntimeConfigEntryView {
    return { key: e.configKey, value: e.configValue, isRuntimeEditable: e.isRuntimeEditable, updatedBy: e.updatedBy, updatedAt: e.updatedAt };
  }
}
