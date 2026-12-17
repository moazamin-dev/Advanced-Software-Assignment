import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditAction } from '../../common/contracts/enums';
import type { AuditWriter, CatalogQueryPort, ClockPort, TransactionRunner } from '../../common/contracts/ports';
import { AUDIT_WRITER, CATALOG_REPOSITORY, CLOCK_PORT, TRANSACTION_RUNNER } from '../../common/contracts/tokens';
import type { AuthenticatedActor, BillerView, CatalogBillerView, Id, PromotionView } from '../../common/contracts/views';
import { BillerNotFoundError, BillerServiceNotFoundError, ConflictError, InvalidPromotionWindowError, PromotionNotFoundError, PromotionOverlapError, ValidationError } from '../../common/errors/errors';
import { CatalogRepository } from './catalog.repository';
import { CreateBillerDto, CreatePromotionDto, CreateServiceDto, ReplaceFieldsDto, UpdateBillerDto, UpdatePromotionDto, UpdateServiceDto } from './dto/catalog.dto';

function actorRef(actor: AuthenticatedActor) { return { id: actor.accountId, type: actor.role as any }; }

@Injectable()
export class CatalogService implements CatalogQueryPort {
  constructor(
    @Inject(CATALOG_REPOSITORY) private readonly repo: CatalogRepository,
    @Inject(AUDIT_WRITER) private readonly audit: AuditWriter,
    @Inject(TRANSACTION_RUNNER) private readonly tx: TransactionRunner,
    @Inject(CLOCK_PORT) private readonly clock: ClockPort,
  ) {}

  async listActiveCatalog(manager?: EntityManager): Promise<CatalogBillerView[]> { void manager;
    const billers = await this.repo.listBillers();
    const result: CatalogBillerView[] = [];
    for (const b of billers.filter((x) => x.isActive)) {
      const services = (await this.repo.listServicesByBiller(b.id)).filter((s) => s.isActive);
      const mapped = [] as CatalogBillerView['services'];
      for (const s of services) {
        const fields = await this.repo.listFieldsByService(s.id);
        mapped.push({
          code: s.code, name: s.name, serviceKind: s.serviceKind,
          inputFields: fields.map((f) => ({ name: f.fieldName, label: f.label, dataType: f.dataType, required: f.isRequired, validationRegex: f.validationRegex, displayOrder: f.displayOrder })),
        });
      }
      result.push({ code: b.code, name: b.name, billerType: b.billerType, services: mapped });
    }
    return result;
  }

  async findActiveBillerByCode(code: string, manager?: EntityManager) { void manager;
    const b = await this.repo.findBillerByCode(code.trim().toUpperCase());
    if (!b || !b.isActive) return null;
    return { id: b.id, code: b.code, name: b.name, billerType: b.billerType, feeStrategyType: b.feeStrategyType, feeConfig: b.feeConfigJson ? JSON.parse(b.feeConfigJson) : null, isActive: b.isActive };
  }

  async isPromotionActive(billerId: Id, at: Date, manager?: EntityManager): Promise<boolean> {
    const date = at.toISOString().slice(0, 10);
    if (manager) return this.repo.hasActivePromotion(billerId, date, manager);
    return this.tx.run((m) => this.repo.hasActivePromotion(billerId, date, m));
  }

  async listBillersAdmin(): Promise<BillerView[]> {
    const billers = await this.repo.listBillers();
    const out: BillerView[] = [];
    for (const b of billers) out.push(await this.getBillerView(b.id));
    return out;
  }

  async getBillerView(id: Id, m?: EntityManager): Promise<BillerView> {
    const biller = await this.repo.findBillerById(id, m);
    if (!biller) throw new BillerNotFoundError();
    const services = await this.repo.listServicesByBiller(id, m);
    const map = new Map<string, any[]>();
    for (const s of services) map.set(s.id, await this.repo.listFieldsByService(s.id, m));
    return this.repo.toBillerView(biller, services, map);
  }

  async createBiller(actor: AuthenticatedActor, dto: CreateBillerDto): Promise<BillerView> {
    return this.tx.run(async (m) => {
      const code = dto.code.trim().toUpperCase();
      const existing = await this.repo.findBillerByCode(code, m);
      if (existing) throw new ConflictError('Biller code already exists');
      const biller = await this.repo.createBiller({ code, name: dto.name.trim(), billerType: dto.billerType, feeStrategyType: dto.feeStrategyType, feeConfigJson: dto.feeConfig ? JSON.stringify(dto.feeConfig) : null, isActive: dto.isActive ?? true }, m);
      for (const s of dto.services ?? []) await this.createServiceInTx(m, biller.id, s);
      const view = await this.getBillerView(biller.id, m);
      await this.audit.write({ actor: actorRef(actor), action: AuditAction.billerCreated, targetTable: 'billers', targetId: biller.id, after: view as any, reason: 'admin create biller' }, m);
      return view;
    });
  }

  async updateBiller(actor: AuthenticatedActor, id: Id, dto: UpdateBillerDto): Promise<BillerView> {
    return this.tx.run(async (m) => {
      const biller = await this.repo.findBillerById(id, m);
      if (!biller) throw new BillerNotFoundError();
      const before = await this.getBillerView(id, m);
      if (dto.name !== undefined) biller.name = dto.name.trim();
      if (dto.billerType !== undefined) biller.billerType = dto.billerType;
      if (dto.feeStrategyType !== undefined) biller.feeStrategyType = dto.feeStrategyType;
      if (dto.feeConfig !== undefined) biller.feeConfigJson = dto.feeConfig ? JSON.stringify(dto.feeConfig) : null;
      if (dto.isActive !== undefined) biller.isActive = dto.isActive;
      biller.updatedAt = this.clock.now();
      await this.repo.saveBiller(biller, m);
      const after = await this.getBillerView(id, m);
      await this.audit.write({ actor: actorRef(actor), action: dto.isActive === false ? AuditAction.billerDisabled : AuditAction.billerUpdated, targetTable: 'billers', targetId: id, before: before as any, after: after as any, reason: 'admin update biller' }, m);
      return after;
    });
  }

  async createService(actor: AuthenticatedActor, billerId: Id, dto: CreateServiceDto): Promise<BillerView> {
    return this.tx.run(async (m) => {
      const biller = await this.repo.findBillerById(billerId, m);
      if (!biller) throw new BillerNotFoundError();
      await this.createServiceInTx(m, billerId, dto);
      const after = await this.getBillerView(billerId, m);
      await this.audit.write({ actor: actorRef(actor), action: AuditAction.billerServiceCreated, targetTable: 'biller_services', targetId: billerId, after: after as any, reason: 'admin create service' }, m);
      return after;
    });
  }

  private async createServiceInTx(m: EntityManager, billerId: Id, dto: CreateServiceDto) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.repo.findServiceByBillerAndCode(billerId, code, m);
    if (existing) throw new ConflictError('Service code already exists for this biller');
    const service = await this.repo.createService({ billerId, code, name: dto.name.trim(), serviceKind: dto.serviceKind, isActive: dto.isActive ?? true }, m);
    if (dto.inputFields?.length) await this.replaceFieldsInTx(m, service.id, { fields: dto.inputFields });
    return service;
  }

  async updateService(actor: AuthenticatedActor, billerId: Id, serviceId: Id, dto: UpdateServiceDto): Promise<BillerView> {
    return this.tx.run(async (m) => {
      const service = await this.repo.findServiceById(serviceId, m);
      if (!service || service.billerId !== billerId) throw new BillerServiceNotFoundError();
      const before = await this.getBillerView(billerId, m);
      if (dto.name !== undefined) service.name = dto.name.trim();
      if (dto.serviceKind !== undefined) service.serviceKind = dto.serviceKind;
      if (dto.isActive !== undefined) service.isActive = dto.isActive;
      service.updatedAt = this.clock.now();
      await this.repo.saveService(service, m);
      const after = await this.getBillerView(billerId, m);
      await this.audit.write({ actor: actorRef(actor), action: dto.isActive === false ? AuditAction.billerServiceDisabled : AuditAction.billerServiceUpdated, targetTable: 'biller_services', targetId: serviceId, before: before as any, after: after as any, reason: 'admin update service' }, m);
      return after;
    });
  }

  async replaceFields(actor: AuthenticatedActor, billerId: Id, serviceId: Id, dto: ReplaceFieldsDto): Promise<BillerView> {
    return this.tx.run(async (m) => {
      const service = await this.repo.findServiceById(serviceId, m);
      if (!service || service.billerId !== billerId) throw new BillerServiceNotFoundError();
      const before = await this.getBillerView(billerId, m);
      await this.replaceFieldsInTx(m, serviceId, dto);
      const after = await this.getBillerView(billerId, m);
      await this.audit.write({ actor: actorRef(actor), action: AuditAction.billerFieldsReplaced, targetTable: 'biller_input_fields', targetId: serviceId, before: before as any, after: after as any, reason: 'admin replace input fields' }, m);
      return after;
    });
  }

  private async replaceFieldsInTx(m: EntityManager, serviceId: Id, dto: ReplaceFieldsDto) {
    const names = new Set<string>();
    for (const f of dto.fields) {
      if (names.has(f.name)) throw new ValidationError(`Duplicate field name: ${f.name}`);
      names.add(f.name);
      if (f.validationRegex) {
        try { new RegExp(f.validationRegex); } catch { throw new ValidationError(`Invalid regex for field ${f.name}`); }
      }
    }
    return this.repo.replaceFields(serviceId, dto.fields.map((f) => ({
      serviceId, fieldName: f.name, label: f.label, dataType: f.dataType, isRequired: f.required, validationRegex: f.validationRegex ?? null, displayOrder: f.displayOrder,
    })) as any, m);
  }

  async listPromotions(): Promise<PromotionView[]> {
    return (await this.repo.listPromotions()).map((p) => this.repo.toPromotionView(p));
  }

  async createPromotion(actor: AuthenticatedActor, dto: CreatePromotionDto): Promise<PromotionView> {
    return this.tx.run(async (m) => {
      if (dto.startDate > dto.endDate) throw new InvalidPromotionWindowError();
      const biller = await this.repo.lockBillerById(dto.billerId, m);
      if (!biller) throw new BillerNotFoundError();
      const overlap = await this.repo.findOverlappingPromotion(dto.billerId, dto.startDate, dto.endDate, null, m);
      if ((dto.isActive ?? true) && overlap) throw new PromotionOverlapError();
      const promo = await this.repo.createPromotion({ billerId: dto.billerId, startDate: dto.startDate, endDate: dto.endDate, isActive: dto.isActive ?? true, createdBy: actor.accountId } as any, m);
      const view = this.repo.toPromotionView(promo);
      await this.audit.write({ actor: actorRef(actor), action: AuditAction.promotionCreated, targetTable: 'promotions', targetId: promo.id, after: view as any, reason: 'admin create promotion' }, m);
      return view;
    });
  }

  async updatePromotion(actor: AuthenticatedActor, id: Id, dto: UpdatePromotionDto): Promise<PromotionView> {
    return this.tx.run(async (m) => {
      const promo = await this.repo.findPromotionById(id, m);
      if (!promo) throw new PromotionNotFoundError();
      const before = this.repo.toPromotionView(promo);
      const nextBillerId = dto.billerId ?? promo.billerId;
      const startDate = dto.startDate ?? promo.startDate;
      const endDate = dto.endDate ?? promo.endDate;
      const isActive = dto.isActive ?? promo.isActive;
      if (startDate > endDate) throw new InvalidPromotionWindowError();
      const biller = await this.repo.lockBillerById(nextBillerId, m);
      if (!biller) throw new BillerNotFoundError();
      if (isActive) {
        const overlap = await this.repo.findOverlappingPromotion(nextBillerId, startDate, endDate, id, m);
        if (overlap) throw new PromotionOverlapError();
      }
      promo.billerId = nextBillerId; promo.startDate = startDate; promo.endDate = endDate; promo.isActive = isActive;
      const saved = await this.repo.savePromotion(promo, m);
      const after = this.repo.toPromotionView(saved);
      await this.audit.write({ actor: actorRef(actor), action: isActive ? AuditAction.promotionUpdated : AuditAction.promotionDisabled, targetTable: 'promotions', targetId: id, before: before as any, after: after as any, reason: 'admin update promotion' }, m);
      return after;
    });
  }
}

