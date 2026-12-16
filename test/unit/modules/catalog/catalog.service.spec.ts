import { CatalogService } from '@app/modules/catalog/catalog.service';
import { AuditAction, BillerServiceKind, BillerType, FeeStrategyType, InputFieldDataType, Role } from '@app/common/contracts/enums';
import { PromotionOverlapError, ValidationError } from '@app/common/errors/errors';

function actor() { return { accountId: 'admin-1', role: Role.ADMIN, tokenId: 't', tokenVersion: 1 } as any; }

describe('CatalogService', () => {
  function make() {
    const billers: any[] = [];
    const services: any[] = [];
    const fields: any[] = [];
    const promotions: any[] = [];
    let id = 1;
    const repo: any = {
      listBillers: jest.fn(async () => billers),
      findBillerById: jest.fn(async (i: string) => billers.find((b) => b.id === i) ?? null),
      findBillerByCode: jest.fn(async (c: string) => billers.find((b) => b.code === c) ?? null),
      createBiller: jest.fn(async (input: any) => { const b = { id: String(id++), ...input, createdAt: new Date(), updatedAt: new Date() }; billers.push(b); return b; }),
      saveBiller: jest.fn(async (b: any) => b),
      createService: jest.fn(async (input: any) => { const s = { id: String(id++), ...input, createdAt: new Date(), updatedAt: new Date() }; services.push(s); return s; }),
      findServiceById: jest.fn(async (i: string) => services.find((s) => s.id === i) ?? null),
      findServiceByBillerAndCode: jest.fn(async (billerId: string, code: string) => services.find((s) => s.billerId === billerId && s.code === code) ?? null),
      listServicesByBiller: jest.fn(async (billerId: string) => services.filter((s) => s.billerId === billerId)),
      saveService: jest.fn(async (s: any) => s),
      listFieldsByService: jest.fn(async (serviceId: string) => fields.filter((f) => f.serviceId === serviceId)),
      replaceFields: jest.fn(async (_serviceId: string, rows: any[]) => { for (const r of rows) fields.push({ id: String(id++), ...r }); return rows; }),
      createPromotion: jest.fn(async (input: any) => { const p = { id: String(id++), createdAt: new Date(), ...input }; promotions.push(p); return p; }),
      findPromotionById: jest.fn(async (i: string) => promotions.find((p) => p.id === i) ?? null),
      savePromotion: jest.fn(async (p: any) => p),
      listPromotions: jest.fn(async () => promotions),
      findOverlappingPromotion: jest.fn(async (billerId: string, startDate: string, endDate: string, excludeId: string | null) => promotions.find((p) => p.billerId === billerId && p.isActive && !(p.endDate < startDate || p.startDate > endDate) && p.id !== excludeId) ?? null),
      hasActivePromotion: jest.fn(async () => false),
      lockBillerById: jest.fn(async (bid: string) => billers.find((b) => b.id === bid) ?? null),
      toBillerView: (b: any, ss: any[], map: Map<string, any[]>) => ({ id: b.id, code: b.code, name: b.name, billerType: b.billerType, feeStrategyType: b.feeStrategyType, feeConfig: b.feeConfigJson ? JSON.parse(b.feeConfigJson) : null, isActive: b.isActive, createdAt: b.createdAt, updatedAt: b.updatedAt, services: ss.map((s) => ({ id: s.id, billerId: s.billerId, code: s.code, name: s.name, serviceKind: s.serviceKind, isActive: s.isActive, inputFields: (map.get(s.id) ?? []).map((f: any) => ({ id: f.id, serviceId: f.serviceId, name: f.fieldName, label: f.label, dataType: f.dataType, required: f.isRequired, validationRegex: f.validationRegex, displayOrder: f.displayOrder })) })) }),
      toPromotionView: (p: any) => ({ id: p.id, billerId: p.billerId, startDate: p.startDate, endDate: p.endDate, isActive: p.isActive, createdBy: p.createdBy, createdAt: p.createdAt }),
    };
    const audit = { write: jest.fn(async () => undefined) };
    const tx = { run: jest.fn(async (work: any) => work({})) };
    const clock = { now: () => new Date('2026-12-16T10:00:00Z') };
    const svc = new CatalogService(repo, audit, tx, clock);
    return { svc, repo, audit, billers, promotions };
  }

  it('creates biller/service/fields and lists public active catalog only', async () => {
    const { svc, audit } = make();
    const created = await svc.createBiller(actor(), {
      code: 'ELECTROCO', name: 'ElectroCo', billerType: BillerType.LIVE, feeStrategyType: FeeStrategyType.FIXED, feeConfig: { fixed: '2.50' }, isActive: true,
      services: [{ code: 'ELECTRICITY', name: 'Electricity', serviceKind: BillerServiceKind.ELECTRICITY, isActive: true, inputFields: [{ name: 'meter', label: 'Meter', dataType: InputFieldDataType.METER_NUMBER, required: true, validationRegex: '^[0-9]{10}$', displayOrder: 0 }] }],
    } as any);
    expect(created.services[0].inputFields[0].name).toBe('meter');
    const list = await svc.listActiveCatalog();
    expect(list).toHaveLength(1);
    expect(list[0].services[0].inputFields[0]).toMatchObject({ name: 'meter', label: 'Meter', required: true, validationRegex: '^[0-9]{10}$' });
    expect(audit.write).toHaveBeenCalled();
  });

  it('hides disabled billers from public catalog', async () => {
    const { svc } = make();
    const b = await svc.createBiller(actor(), { code: 'AQUACO', name: 'AquaCo', billerType: BillerType.LIVE, feeStrategyType: FeeStrategyType.FIXED, isActive: true } as any);
    await svc.updateBiller(actor(), b.id, { isActive: false } as any);
    expect(await svc.listActiveCatalog()).toHaveLength(0);
  });

  it('rejects overlapping active promotions', async () => {
    const { svc } = make();
    const b = await svc.createBiller(actor(), { code: 'NETCO', name: 'NetCo', billerType: BillerType.BATCH, feeStrategyType: FeeStrategyType.TIERED, isActive: true } as any);
    await svc.createPromotion(actor(), { billerId: b.id, startDate: '2026-12-01', endDate: '2026-12-10', isActive: true } as any);
    await expect(svc.createPromotion(actor(), { billerId: b.id, startDate: '2026-12-10', endDate: '2026-12-15', isActive: true } as any)).rejects.toBeInstanceOf(PromotionOverlapError);
  });

  it('validates invalid regex on fields', async () => {
    const { svc } = make();
    const b = await svc.createBiller(actor(), { code: 'TOPUP', name: 'TopUpNet', billerType: BillerType.LIVE, feeStrategyType: FeeStrategyType.PERCENT_MIN, isActive: true, services: [{ code: 'MOBILE', name: 'Mobile', serviceKind: BillerServiceKind.MOBILE_TOPUP, isActive: true }] } as any);
    const serviceId = b.services[0].id;
    await expect(svc.replaceFields(actor(), b.id, serviceId, { fields: [{ name: 'phone', label: 'Phone', dataType: InputFieldDataType.PHONE_EG, required: true, validationRegex: '[', displayOrder: 0 }] } as any)).rejects.toBeInstanceOf(ValidationError);
  });
});
