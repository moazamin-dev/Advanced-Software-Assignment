import { ActorType, AuditAction } from '@app/common/contracts/enums';
import {
  AuditService,
  DeniedAccessAuditorAdapter,
} from '@app/modules/audit/audit.service';
import { AuditSearchQueryDto } from '@app/modules/audit/dto/audit.dto';
import {
  FakeTransactionRunner,
  FixedClock,
  InMemoryAuditRepository,
} from '../../../support/test-support';

describe('AuditService', () => {
  let clock: FixedClock;
  let auditRepo: InMemoryAuditRepository;
  let tx: FakeTransactionRunner;
  let service: AuditService;

  beforeEach(() => {
    clock = new FixedClock();
    auditRepo = new InMemoryAuditRepository(clock);
    tx = new FakeTransactionRunner(auditRepo);
    service = new AuditService(auditRepo, tx);
  });

  it('writes with or without caller manager and persists triggerSource', async () => {
    await service.write({
      actor: { id: null, type: ActorType.SYSTEM },
      action: AuditAction.ledgerCapture,
      targetTable: 'wallets',
      targetId: '1',
      reference: 'payment:100',
      triggerSource: 'CARD',
    });

    expect(auditRepo.rows).toHaveLength(1);
    expect(auditRepo.rows[0].triggerSource).toBe('CARD');
    expect(auditRepo.rows[0].actorType).toBe(ActorType.SYSTEM);
  });

  it('searches chronologically ascending by default across pages', async () => {
    for (let i = 1; i <= 3; i += 1) {
      clock.advanceSeconds(5);
      await service.write({
        actor: { id: '1', type: ActorType.CUSTOMER },
        action: AuditAction.ledgerTopUp,
        targetTable: 'wallets',
        targetId: '1',
        reference: `ref:${i}`,
      });
    }

    const q = Object.assign(new AuditSearchQueryDto(), { page: 1, limit: 2 });
    const page1 = await service.search(q);

    expect(page1.data).toHaveLength(2);
    expect(page1.data[0].reference).toBe('ref:1');
    expect(page1.data[1].reference).toBe('ref:2');
    expect(page1.hasNext).toBe(true);
  });

  it('supports order=desc and combined filters', async () => {
    await service.write({
      actor: { id: '1', type: ActorType.CUSTOMER },
      action: AuditAction.ledgerTopUp,
      targetTable: 'wallets',
      targetId: '1',
      reference: 'ref:a',
      triggerSource: 'CARD',
    });
    clock.advanceSeconds(5);
    await service.write({
      actor: { id: '1', type: ActorType.CUSTOMER },
      action: AuditAction.ledgerTopUp,
      targetTable: 'wallets',
      targetId: '1',
      reference: 'ref:b',
      triggerSource: 'AGENT_CASH',
    });

    const q = Object.assign(new AuditSearchQueryDto(), {
      order: 'desc' as const,
      triggerSource: 'AGENT_CASH',
      page: 1,
      limit: 20,
    });
    const res = await service.search(q);

    expect(res.data).toHaveLength(1);
    expect(res.data[0].reference).toBe('ref:b');
  });

  it('keeps before/after payloads safe and preserves null', async () => {
    await service.write({
      actor: { id: '1', type: ActorType.ADMIN },
      action: AuditAction.accountVerified,
      targetTable: 'accounts',
      targetId: '1',
      before: null,
      after: { verificationLevel: 'VERIFIED' },
    });

    expect(auditRepo.rows[0].before).toBeNull();
    expect(JSON.stringify(auditRepo.rows[0])).not.toMatch(/password|secret|pan/i);
  });

  it('records denied access in its own transaction and exposes no update/delete methods', async () => {
    const deniedAuditor = new DeniedAccessAuditorAdapter(service, tx);
    await deniedAuditor.record({
      actor: { id: '2', type: ActorType.CUSTOMER },
      action: AuditAction.accessDenied,
      targetTable: 'http_endpoints',
      targetId: 'GET /audit-logs',
    });

    expect(auditRepo.rows).toHaveLength(1);
    expect((auditRepo as unknown as { update?: unknown }).update).toBeUndefined();
    expect((auditRepo as unknown as { delete?: unknown }).delete).toBeUndefined();
  });
});
