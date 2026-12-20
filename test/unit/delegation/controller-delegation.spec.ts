import { AppController } from '../../../src/app.controller';
import { AppService } from '../../../src/app.service';
import { AccountsController } from '../../../src/modules/accounts/accounts.controller';
import { AuditController } from '../../../src/modules/audit/audit.controller';
import { AuthController } from '../../../src/modules/auth/auth.controller';
import { BillingController } from '../../../src/modules/billing/billing.controller';
import { CatalogController } from '../../../src/modules/catalog/catalog.controller';
import { AdminCatalogController } from '../../../src/modules/catalog/admin-catalog.controller';
import { PaymentsController } from '../../../src/modules/payments/payments.controller';
import { ReconciliationController } from '../../../src/modules/reconciliation/reconciliation.controller';
import { SupportController } from '../../../src/modules/support/support.controller';
import { AdminReportsController } from '../../../src/modules/system-config/admin-reports.controller';
import { SystemConfigController } from '../../../src/modules/system-config/system-config.controller';
import { WalletsController } from '../../../src/modules/wallets/wallets.controller';
import { Role } from '../../../src/common/contracts/enums';
import { Money } from '../../../src/common/money/money';

const actor: any = { accountId: 'acct-1', role: Role.CUSTOMER };
const account: any = {
  id: 'acct-1',
  mobile: '01000000000',
  fullName: 'Test User',
  role: Role.CUSTOMER,
  verificationLevel: 'BASIC',
  status: 'ACTIVE',
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

describe('Controller delegation paths (coverage)', () => {
  it('delegates system/health endpoints', () => {
    const service = { getHello: jest.fn().mockReturnValue('PayLink API is running'), getHealth: jest.fn().mockReturnValue({ status: 'ok', uptime: 1 }) };
    const controller = new AppController(service as unknown as AppService);
    expect(controller.getHello()).toBe('PayLink API is running');
    expect(controller.getHealth()).toEqual({ status: 'ok', uptime: 1 });
  });

  it('delegates account verification and audit search', async () => {
    const accounts = { upgradeToVerified: jest.fn().mockResolvedValue(account) };
    const accountController = new AccountsController(accounts as any);
    await expect(accountController.upgrade('acct-1', { reason: 'manual review' } as any, actor)).resolves.toMatchObject({ id: 'acct-1' });
    expect(accounts.upgradeToVerified).toHaveBeenCalledWith(actor, 'acct-1', 'manual review');

    const audit = { search: jest.fn().mockResolvedValue({ data: [], page: 1, limit: 20, hasNext: false }) };
    const auditController = new AuditController(audit as any);
    await expect(auditController.search({ page: 1, limit: 20 } as any)).resolves.toMatchObject({ page: 1 });
  });

  it('delegates all auth operations and shapes the token response', async () => {
    const result = {
      account,
      tokens: { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 },
    };
    const auth = {
      register: jest.fn().mockResolvedValue(result),
      login: jest.fn().mockResolvedValue(result),
      refresh: jest.fn().mockResolvedValue(result),
      logout: jest.fn().mockResolvedValue(undefined),
    };
    const controller = new AuthController(auth as any);

    await expect(controller.register({ mobile: '01000000000', password: 'pw' } as any)).resolves.toMatchObject({ accessToken: 'a', tokenType: 'Bearer' });
    await expect(controller.login({ mobile: '01000000000', password: 'pw' } as any)).resolves.toMatchObject({ refreshToken: 'r' });
    await expect(controller.refresh({ refreshToken: 'r' } as any)).resolves.toMatchObject({ expiresIn: 900 });
    await expect(controller.logout(actor, { refreshToken: 'r' } as any)).resolves.toBeUndefined();
    expect(auth.logout).toHaveBeenCalledWith(actor, 'r');
  });

  it('delegates billing, catalog and admin catalog endpoints', async () => {
    const billing = {
      listBillers: jest.fn().mockResolvedValue([{ code: 'ELECTROCO' }]),
      inquire: jest.fn().mockResolvedValue({ quoteId: 'q1', total: '102.50' }),
    };
    const billingController = new BillingController(billing as any);
    await expect(billingController.listBillers()).resolves.toEqual({ billers: [{ code: 'ELECTROCO' }] });
    await expect(billingController.createQuote({
      billerCode: 'ELECTROCO',
      serviceCode: 'ELECTRICITY',
      subscriberIdentifier: '12345678',
      requestedAmount: '100.00',
      customerId: undefined,
    } as any, actor)).resolves.toMatchObject({ quoteId: 'q1' });

    const catalog = {
      listActiveCatalog: jest.fn().mockResolvedValue([]),
      listBillersAdmin: jest.fn().mockResolvedValue([]),
      createBiller: jest.fn().mockResolvedValue({ id: 'b1' }),
      updateBiller: jest.fn().mockResolvedValue({ id: 'b1' }),
      createService: jest.fn().mockResolvedValue({ id: 's1' }),
      updateService: jest.fn().mockResolvedValue({ id: 's1' }),
      replaceFields: jest.fn().mockResolvedValue({ ok: true }),
      listPromotions: jest.fn().mockResolvedValue([]),
      createPromotion: jest.fn().mockResolvedValue({ id: 'p1' }),
      updatePromotion: jest.fn().mockResolvedValue({ id: 'p1' }),
    };
    const publicCatalog = new CatalogController(catalog as any);
    await expect(publicCatalog.list()).resolves.toEqual([]);
    const admin = new AdminCatalogController(catalog as any);
    await expect(admin.createBiller(actor, {} as any)).resolves.toEqual({ id: 'b1' });
    await expect(admin.listBillers()).resolves.toEqual([]);
    await expect(admin.updateBiller(actor, 'b1', {} as any)).resolves.toEqual({ id: 'b1' });
    await expect(admin.createService(actor, 'b1', {} as any)).resolves.toEqual({ id: 's1' });
    await expect(admin.updateService(actor, 'b1', 's1', {} as any)).resolves.toEqual({ id: 's1' });
    await expect(admin.replaceFields(actor, 'b1', 's1', {} as any)).resolves.toEqual({ ok: true });
    await expect(admin.listPromotions()).resolves.toEqual([]);
    await expect(admin.createPromotion(actor, {} as any)).resolves.toEqual({ id: 'p1' });
    await expect(admin.updatePromotion(actor, 'p1', {} as any)).resolves.toEqual({ id: 'p1' });
  });

  it('delegates payments, reconciliation, support, reports and wallet endpoints', async () => {
    const paymentsService = { pay: jest.fn().mockResolvedValue({ status: 'COMPLETED', paymentRef: 'p1' }) };
    const payments = new PaymentsController(paymentsService as any);
    const res = { status: jest.fn().mockReturnThis() };
    await expect(payments.pay({ quoteId: 'q1' } as any, 'k1', res as any, actor)).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(res.status).toHaveBeenCalledWith(200);

    const reconciliationService = { importSettlementFile: jest.fn().mockResolvedValue({ status: 'PROCESSED' }) };
    const netcoService = {
      uploadBatch: jest.fn().mockResolvedValue({ paymentCount: 0 }),
      importResults: jest.fn().mockResolvedValue({ paid: 0 }),
    };
    const reconciliation = new ReconciliationController(reconciliationService as any, netcoService as any);
    await expect(reconciliation.importSettlement('ELECTROCO', { raw: 'a,b\n' } as any)).resolves.toEqual({ status: 'PROCESSED' });
    await expect(reconciliation.uploadNetCoBatch({} as any)).resolves.toEqual({ paymentCount: 0 });
    await expect(reconciliation.importNetCoResults({ raw: 'x' } as any)).resolves.toEqual({ paid: 0 });

    const paymentSupport = { getByReference: jest.fn().mockResolvedValue({ payment: {} }) };
    const accountSupport = { block: jest.fn().mockResolvedValue({ status: 'BLOCKED' }), unblock: jest.fn().mockResolvedValue({ status: 'ACTIVE' }) };
    const support = new SupportController(paymentSupport as any, accountSupport as any);
    await expect(support.getPayment(actor, 'p1')).resolves.toEqual({ payment: {} });
    await expect(support.block(actor, 'acct-2', { reason: 'fraud' } as any)).resolves.toEqual({ status: 'BLOCKED' });
    await expect(support.unblock(actor, 'acct-2', { reason: 'resolved' } as any)).resolves.toEqual({ status: 'ACTIVE' });

    const reports = { dailyTotals: jest.fn().mockResolvedValue({ date: '2026-12-15' }) };
    const reportController = new AdminReportsController(reports as any);
    await expect(reportController.getDailyTotals({ date: '2026-12-15' } as any)).resolves.toEqual({ date: '2026-12-15' });

    const config = { list: jest.fn().mockReturnValue([]), update: jest.fn().mockReturnValue({ key: 'k', value: 'v' }) };
    const configController = new SystemConfigController(config as any);
    expect(configController.list()).toEqual([]);
    expect(configController.update(actor, 'k', { value: 'v', reason: 'change' } as any)).toEqual({ key: 'k', value: 'v' });

    const wallets = {
      getBalances: jest.fn().mockResolvedValue({ available: '100.00', held: '0.00' }),
      getHistory: jest.fn().mockResolvedValue({ data: [], page: 1 }),
    };
    const topUps = {
      cardTopUp: jest.fn().mockResolvedValue({ ok: true }),
      agentCashTopUp: jest.fn().mockResolvedValue({ ok: true }),
    };
    const walletController = new WalletsController(wallets as any, topUps as any);
    await expect(walletController.balance(actor)).resolves.toEqual({ available: '100.00', held: '0.00' });
    await expect(walletController.history(actor, { page: 1 } as any)).resolves.toEqual({ data: [], page: 1 });
    await expect(walletController.cardTopUp(actor, { amount: '10.00', pan: '4111' } as any, 'idem-1')).resolves.toEqual({ ok: true });
    expect(topUps.cardTopUp).toHaveBeenCalledWith(actor, { amount: Money.from('10.00'), pan: '4111', idempotencyKey: 'idem-1' });
    await expect(walletController.agentCashTopUp(actor, { customerMobile: '01000000000', amount: '10.00' } as any, 'idem-2')).resolves.toEqual({ ok: true });
  });
});
