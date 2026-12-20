import { SystemConfigService } from '@app/modules/system-config/system-config.service';
import { AuditAction, BillerServiceKind, Role } from '@app/common/contracts/enums';
import { ConfigNotEditableError, InvalidConfigValueError } from '@app/common/errors/errors';

function actor() { return { accountId: 'admin-1', role: Role.ADMIN, tokenId: 't', tokenVersion: 1 } as any; }

describe('SystemConfigService', () => {
  function make() {
    const rows = new Map<string, any>([
      ['limits.single_payment.min', { configKey: 'limits.single_payment.min', configValue: '5.00', isRuntimeEditable: true, updatedBy: null, updatedAt: new Date() }],
      ['limits.single_payment.max', { configKey: 'limits.single_payment.max', configValue: '10000.00', isRuntimeEditable: true, updatedBy: null, updatedAt: new Date() }],
      ['limits.daily_payment.basic', { configKey: 'limits.daily_payment.basic', configValue: '5000.00', isRuntimeEditable: true, updatedBy: null, updatedAt: new Date() }],
      ['fees.mobile_topup.rate_percent', { configKey: 'fees.mobile_topup.rate_percent', configValue: '1.5', isRuntimeEditable: true, updatedBy: null, updatedAt: new Date() }],
      ['fees.mobile_topup.min_fee', { configKey: 'fees.mobile_topup.min_fee', configValue: '1.00', isRuntimeEditable: true, updatedBy: null, updatedAt: new Date() }],
    ]);
    const repo: any = {
      findByKey: jest.fn(async (k: string) => rows.get(k) ?? null),
      list: jest.fn(async () => Array.from(rows.values())),
      save: jest.fn(async (e: any) => { rows.set(e.configKey, e); return e; }),
      toView: (e: any) => ({ key: e.configKey, value: e.configValue, isRuntimeEditable: e.isRuntimeEditable, updatedBy: e.updatedBy, updatedAt: e.updatedAt }),
    };
    const audit = { write: jest.fn(async () => undefined) };
    const denied = { record: jest.fn(async () => undefined) };
    const tx = { run: jest.fn(async (work: any) => work({})) };
    const clock = { now: () => new Date('2026-12-16T10:00:00Z') };
    return { svc: new SystemConfigService(repo, audit, denied, tx, clock), repo, audit, denied, rows };
  }

  it('updates editable config and audits before/after', async () => {
    const { svc, audit, rows } = make();
    const updated = await svc.update(actor(), 'limits.daily_payment.basic', '4000.00', 'policy change');
    expect(updated.value).toBe('4000.00');
    expect(rows.get('limits.daily_payment.basic').configValue).toBe('4000.00');
    expect(audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: AuditAction.configUpdated, targetId: 'limits.daily_payment.basic' }), expect.anything());
  });

  it('exposes runtime fee config in the fee-strategy shape', async () => {
    const { svc } = make();
    await expect(svc.getFeeConfig(BillerServiceKind.MOBILE_TOPUP)).resolves.toEqual({
      rate: '0.015',
      minimumFee: '1.00',
    });
  });

  it('rejects non-editable/core-rule keys and audits denial', async () => {
    const { svc, denied, audit } = make();
    await expect(svc.update(actor(), 'commission.agent_rate', '0.40', 'try')).rejects.toBeInstanceOf(ConfigNotEditableError);
    expect(denied.record).toHaveBeenCalledWith(expect.objectContaining({ action: AuditAction.configUpdateDenied, targetId: 'commission.agent_rate' }));
    expect(audit.write).not.toHaveBeenCalled();
  });

  it('rejects invalid values and min>max', async () => {
    const { svc } = make();
    await expect(svc.update(actor(), 'fees.mobile_topup.rate_percent', '-1', 'bad')).rejects.toBeInstanceOf(InvalidConfigValueError);
    await expect(svc.update(actor(), 'limits.single_payment.min', '20000.00', 'bad')).rejects.toBeInstanceOf(InvalidConfigValueError);
  });
});
