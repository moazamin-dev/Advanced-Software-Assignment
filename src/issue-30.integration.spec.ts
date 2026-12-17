import {
  DynamicModule,
  INestApplicationContext,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { TopUpNetCallbackController } from './callbacks/topupnet-callback.controller';
import { TopUpNetCallbackModule } from './callbacks/topupnet-callback.module';
import { InMemoryBillerCallbackRepository } from './callbacks/testing/in-memory-biller-callback.repository';
import { PaymentRecord } from './payments/payment.contract';
import { PaymentTransitionService } from './payments/payment-transition.service';
import { FakeWalletLedger } from './payments/testing/fake-wallet-ledger';
import { InMemoryPaymentRepository } from './payments/testing/in-memory-payment.repository';
import { signHmacSha256 } from './biller-integration/shared/signing/hmac-signature';
import { NotificationHistoryService } from './notifications/notification-history.service';
import { NotificationModule } from './notifications/notification.module';
import { NotificationRetryWorker } from './notifications/notification-retry.worker';
import { NotificationService } from './notifications/notification.service';
import { createFakeNotificationProviders } from './notifications/testing/fake-notification.providers';
import { InMemoryNotificationRepository } from './notifications/testing/in-memory-notification.repository';
import { ReconciliationMatchingService } from './reconciliation/reconciliation.matching.service';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { buildReconciliationReport } from './reconciliation/reconciliation-report';
import { ReconciliationResolutionService } from './reconciliation/reconciliation-resolution.service';
import { SettlementIngestionService } from './reconciliation/settlement-ingestion.service';
import { SettlementFileRecord } from './reconciliation/settlement.contract';
import { parseSettlementFile } from './reconciliation/settlement-file.parser';
import { InMemoryReconciliationDiscrepancyRepository } from './reconciliation/testing/in-memory-reconciliation.repository';
import { InMemorySettlementFileRepository } from './reconciliation/testing/in-memory-settlement-file.repository';

const NOW = new Date('2026-12-17T10:20:30.000Z');
const CALLBACK_SECRET = 'topupnet-callback-secret';
const HEADER = 'paylinkReference,billerReference,amount,currency';

const contexts: INestApplicationContext[] = [];

async function createContext(module: DynamicModule): Promise<INestApplicationContext> {
  const context = await NestFactory.createApplicationContext(module, {
    logger: false,
  });
  contexts.push(context);
  return context;
}

afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts.length = 0;
  jest.useRealTimers();
});

function payment(overrides: Partial<PaymentRecord> = {}): PaymentRecord {
  return {
    id: 'payment-1',
    paymentRef: 'PL-1',
    billerCode: 'ELECTROCO',
    customerId: 'customer-1',
    state: 'UNKNOWN',
    principalAmount: '100.00',
    serviceFee: '2.00',
    totalAmount: '102.00',
    commissionAmount: '0.80',
    currency: 'EGP',
    createdAt: new Date('2026-12-16T10:20:30.000Z'),
    ...overrides,
  };
}

function settlementFile(
  overrides: Partial<SettlementFileRecord> = {},
): SettlementFileRecord {
  return {
    id: 'file-1',
    billerCode: 'ELECTROCO',
    businessDate: '2026-12-17',
    fileHash: 'a'.repeat(64),
    status: 'RECEIVED',
    lineCount: 1,
    duplicateLineCount: 0,
    malformedLineCount: 0,
    receivedAt: NOW,
    errors: [],
    ...overrides,
  };
}

describe('Issue #30 end-to-end integration', () => {
  describe('TopUpNet callbacks', () => {
    const successPayload = {
      paylinkReference: 'PL-CB-1',
      status: 'SUCCESS',
      billerReference: 'BILLER-REF-1',
      transactionId: 'TX-1',
    };

    function callbackRequest(
      payload: Record<string, unknown>,
      signature?: string | null,
    ) {
      const rawBody = JSON.stringify(payload);
      return {
        rawBody,
        body: payload,
        headers:
          signature === null
            ? {}
            : {
                'x-signature':
                  signature ?? signHmacSha256(rawBody, CALLBACK_SECRET),
              },
      };
    }

    async function createCallbackHarness() {
      const record = payment({
        id: 'callback-payment',
        paymentRef: 'PL-CB-1',
        billerCode: 'TOPUPNET',
        state: 'UNKNOWN',
      });
      const paymentRepository = new InMemoryPaymentRepository([record]);
      const callbackRepository = new InMemoryBillerCallbackRepository();
      const publish = jest.fn();
      const context = await createContext(
        TopUpNetCallbackModule.forRoot({
          paymentRepository,
          callbackRepository,
          hmacSecret: CALLBACK_SECRET,
          events: { publish },
          now: () => NOW,
        }),
      );

      return {
        record,
        paymentRepository,
        callbackRepository,
        publish,
        controller: context.get(TopUpNetCallbackController),
      };
    }

    it('processes a valid callback once', async () => {
      const harness = await createCallbackHarness();

      const result = await harness.controller.handle(
        callbackRequest(successPayload),
      );

      expect(result).toMatchObject({
        disposition: 'PROCESSED',
        outcome: 'COMPLETED',
        paylinkReference: 'PL-CB-1',
      });
      expect(
        (await harness.paymentRepository.findById(harness.record.id))?.state,
      ).toBe('COMPLETED');
      expect(
        await harness.paymentRepository.listTransitions(harness.record.id),
      ).toHaveLength(1);
      expect(harness.publish).toHaveBeenCalledTimes(1);
    });

    it.each([null, '', 'not-hex'])(
      'returns 401 for a missing or invalid signature (%p) with no changes',
      async (signature) => {
        const harness = await createCallbackHarness();

        const error = await harness.controller
          .handle(callbackRequest(successPayload, signature))
          .catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(UnauthorizedException);
        expect((error as UnauthorizedException).getStatus()).toBe(401);
        expect(
          (await harness.paymentRepository.findById(harness.record.id))
            ?.state,
        ).toBe('UNKNOWN');
        expect(
          await harness.paymentRepository.listTransitions(harness.record.id),
        ).toHaveLength(0);
        expect(harness.callbackRepository.all()).toHaveLength(0);
        expect(harness.publish).not.toHaveBeenCalled();
      },
    );

    it('returns 404 for an unknown PayLink reference', async () => {
      const harness = await createCallbackHarness();
      const payload = {
        ...successPayload,
        paylinkReference: 'PL-UNKNOWN',
      };

      const error = await harness.controller
        .handle(callbackRequest(payload))
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getStatus()).toBe(404);
      expect(harness.callbackRepository.all()).toHaveLength(0);
      expect(harness.publish).not.toHaveBeenCalled();
    });

    it('returns 200 for a duplicate without a second transition or notification', async () => {
      const harness = await createCallbackHarness();

      await harness.controller.handle(callbackRequest(successPayload));
      const duplicate = await harness.controller.handle(
        callbackRequest(successPayload),
      );

      expect(duplicate.disposition).toBe('DUPLICATE');
      expect(
        await harness.paymentRepository.listTransitions(harness.record.id),
      ).toHaveLength(1);
      expect(harness.publish).toHaveBeenCalledTimes(1);
      expect(harness.callbackRepository.all()).toHaveLength(1);
    });

    it('returns 200 for a conflicting final-state callback and records it', async () => {
      const harness = await createCallbackHarness();

      await harness.controller.handle(callbackRequest(successPayload));
      const conflict = await harness.controller.handle(
        callbackRequest({ ...successPayload, status: 'FAILED' }),
      );

      expect(conflict.disposition).toBe('CONFLICT');
      expect(
        (await harness.paymentRepository.findById(harness.record.id))?.state,
      ).toBe('COMPLETED');
      expect(
        await harness.paymentRepository.listTransitions(harness.record.id),
      ).toHaveLength(1);
      expect(harness.publish).toHaveBeenCalledTimes(1);
      expect(
        await harness.callbackRepository.listDiscrepancies('PL-CB-1'),
      ).toHaveLength(1);
    });
  });

  describe('Notifications', () => {
    async function createNotificationHarness() {
      let now = NOW;
      let sequence = 0;
      const repository = new InMemoryNotificationRepository();
      const providers = createFakeNotificationProviders();
      const context = await createContext(
        NotificationModule.forRoot({
          repository,
          providers: Object.values(providers),
          now: () => now,
          idFactory: () => `notification-${++sequence}`,
        }),
      );

      return {
        repository,
        providers,
        service: context.get(NotificationService),
        worker: context.get(NotificationRetryWorker),
        history: context.get(NotificationHistoryService),
        getNow: () => now,
        advance: (milliseconds: number) => {
          now = new Date(now.getTime() + milliseconds);
        },
      };
    }

    it('fans a Completed payment out across SMS and push', async () => {
      const harness = await createNotificationHarness();
      const record = payment({ state: 'COMPLETED' });

      await harness.service.notifyPaymentOutcome(record);

      const notifications = await harness.repository.listByPayment(
        record.paymentRef,
      );
      expect(notifications.map((item) => item.channel).sort()).toEqual([
        'PUSH',
        'SMS',
      ]);
      expect(
        notifications.every((item) => item.status === 'DELIVERED'),
      ).toBe(true);
      expect(harness.providers.IN_TERMINAL.attempts).toHaveLength(0);
    });

    it('fans a Failed agent payment out across all three channels', async () => {
      const harness = await createNotificationHarness();
      const record = payment({ state: 'FAILED', agentId: 'agent-1' });

      await harness.service.notifyPaymentOutcome(record);

      const notifications = await harness.repository.listByPayment(
        record.paymentRef,
      );
      expect(notifications).toHaveLength(4);
      expect(notifications.map((item) => item.channel)).toEqual(
        expect.arrayContaining(['SMS', 'PUSH', 'IN_TERMINAL']),
      );
      expect(harness.providers.IN_TERMINAL.attempts).toHaveLength(1);
    });

    it('retries 4 times with backoff, resumes persisted state, and marks UNDELIVERED', async () => {
      const harness = await createNotificationHarness();
      const record = payment({ state: 'COMPLETED' });
      const before = JSON.stringify(record);
      harness.providers.SMS.failWith(
        new Error('SMS down; card 4111 1111 1111 1111'),
      );

      await harness.service.notifyPaymentOutcome(record);

      let sms = (
        await harness.repository.listByPayment(record.paymentRef)
      ).find((item) => item.channel === 'SMS');
      expect(sms).toMatchObject({ status: 'PENDING', attemptCount: 1 });
      expect(sms?.nextRetryAt?.getTime()).toBe(NOW.getTime() + 10_000);

      const runRestartedWorker = async (advanceMs: number) => {
        harness.advance(advanceMs);
        const worker = new NotificationRetryWorker({
          repository: harness.repository,
          providers: Object.values(harness.providers),
          now: () => harness.getNow(),
        });
        await worker.runDue();
      };

      await runRestartedWorker(10_000);
      sms = (
        await harness.repository.listByPayment(record.paymentRef)
      ).find((item) => item.channel === 'SMS');
      expect(sms).toMatchObject({ status: 'PENDING', attemptCount: 2 });
      expect(sms?.nextRetryAt?.getTime()).toBe(
        NOW.getTime() + 10_000 + 45_000,
      );

      await runRestartedWorker(45_000);
      sms = (
        await harness.repository.listByPayment(record.paymentRef)
      ).find((item) => item.channel === 'SMS');
      expect(sms).toMatchObject({ status: 'PENDING', attemptCount: 3 });

      await runRestartedWorker(150_000);
      sms = (
        await harness.repository.listByPayment(record.paymentRef)
      ).find((item) => item.channel === 'SMS');
      expect(sms).toMatchObject({
        status: 'UNDELIVERED',
        attemptCount: 4,
      });
      expect(sms?.lastError).not.toContain('4111 1111 1111 1111');

      expect(harness.providers.SMS.attempts).toHaveLength(4);
      expect(harness.providers.PUSH.attempts).toHaveLength(1);

      const history = await harness.history.forPayment(record.paymentRef);
      expect(history.hasUndelivered).toBe(true);
      expect(
        history.entries.find((entry) => entry.channel === 'SMS'),
      ).toMatchObject({
        status: 'UNDELIVERED',
        attemptCount: 4,
      });

      expect(JSON.stringify(record)).toBe(before);
      expect(record.state).toBe('COMPLETED');
    });
  });

  describe('Settlement reconciliation', () => {
    async function createSettlementHarness(
      payments: readonly PaymentRecord[],
    ) {
      const paymentRepository = new InMemoryPaymentRepository(payments);
      const wallet = new FakeWalletLedger();
      const publish = jest.fn();
      const transitionService = new PaymentTransitionService({
        repository: paymentRepository,
        events: { publish },
        now: () => NOW,
      });
      const settlementFileRepository =
        new InMemorySettlementFileRepository();
      const discrepancyRepository =
        new InMemoryReconciliationDiscrepancyRepository();
      const context = await createContext(
        ReconciliationModule.forRoot({
          settlementFileRepository,
          discrepancyRepository,
          paymentRepository,
          transitionService,
          walletLedger: wallet,
          now: () => NOW,
        }),
      );

      return {
        paymentRepository,
        wallet,
        publish,
        settlementFileRepository,
        discrepancyRepository,
        ingestion: context.get(SettlementIngestionService),
        matching: context.get(ReconciliationMatchingService),
        resolution: context.get(ReconciliationResolutionService),
      };
    }

    it('ingests once, detects duplicate files, and flags duplicate lines', async () => {
      const harness = await createSettlementHarness([]);
      const content = [
        HEADER,
        'PL-1,REF-1,100.00,EGP',
        'PL-1,REF-1,100.00,EGP',
      ].join('\r\n');

      const first = await harness.ingestion.ingest({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        content,
      });
      const second = await harness.ingestion.ingest({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        content,
      });

      expect(first.file.duplicateLineCount).toBe(1);
      expect(second.duplicateFile).toBe(true);
      expect(
        await harness.settlementFileRepository.listByBiller('ELECTROCO'),
      ).toHaveLength(1);
    });

    it('matches per biller and produces a discrepancy report', async () => {
      const payments = [
        payment({ id: 'p1', paymentRef: 'PL-1', state: 'COMPLETED' }),
        payment({
          id: 'p2',
          paymentRef: 'PL-2',
          state: 'COMPLETED',
          principalAmount: '50.50',
        }),
        payment({
          id: 'p3',
          paymentRef: 'PL-3',
          state: 'COMPLETED',
          principalAmount: '25.00',
        }),
      ];
      const harness = await createSettlementHarness(payments);
      const parsed = parseSettlementFile(
        [
          HEADER,
          'PL-1,REF-1,100.00,EGP',
          'PL-2,REF-2,99.99,EGP',
          'PL-X,REF-X,10.00,EGP',
        ].join('\r\n'),
      );

      const result = await harness.matching.match({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        settlementFile: settlementFile(),
        parsed,
        payments,
      });
      const report = buildReconciliationReport({
        businessDate: '2026-12-17',
        generatedAt: NOW,
        results: [result],
      });

      expect(report.summaries[0]).toMatchObject({
        billerCode: 'ELECTROCO',
        matchedCount: 1,
        matchedTotal: '100.00',
        mismatchCount: 1,
        missingInPaylinkCount: 1,
        missingInFileCount: 1,
        unresolvedCount: 3,
      });
    });

    it('completes an Unknown payment confirmed paid by settlement', async () => {
      const record = payment({ paymentRef: 'PL-7' });
      const harness = await createSettlementHarness([record]);
      const parsed = parseSettlementFile(
        [HEADER, 'PL-7,REF-7,100.00,EGP'].join('\r\n'),
      );

      const result = await harness.resolution.resolve({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        settlementFile: settlementFile(),
        parsed,
        payments: [record],
      });

      expect(result.completed).toEqual(['PL-7']);
      expect(
        (await harness.paymentRepository.findById(record.id))?.state,
      ).toBe('COMPLETED');
    });

    it('refunds a confirmed non-receipt with one RELEASE', async () => {
      const record = payment({ paymentRef: 'PL-8' });
      const harness = await createSettlementHarness([record]);
      const parsed = parseSettlementFile(
        [HEADER, 'PL-OTHER,REF-X,1.00,EGP'].join('\r\n'),
      );

      const result = await harness.resolution.resolve({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        settlementFile: settlementFile(),
        parsed,
        payments: [record],
      });

      expect(result.refunded).toEqual(['PL-8']);
      expect(
        (await harness.paymentRepository.listTransitions(record.id)).map(
          (transition) => transition.toState,
        ),
      ).toEqual(['FAILED', 'REFUNDED']);
      expect(harness.wallet.entries).toEqual([
        expect.objectContaining({ type: 'RELEASE', paymentRef: 'PL-8' }),
      ]);
    });

    it('leaves Unknown untouched for missing or invalid files', async () => {
      const record = payment({ paymentRef: 'PL-9' });
      const harness = await createSettlementHarness([record]);

      const missing = await harness.resolution.resolve({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        payments: [record],
      });
      const invalid = await harness.resolution.resolve({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        settlementFile: settlementFile({ status: 'INVALID' }),
        parsed: parseSettlementFile(''),
        payments: [record],
      });

      expect(missing.unchanged).toEqual(['PL-9']);
      expect(invalid.unchanged).toEqual(['PL-9']);
      expect(
        (await harness.paymentRepository.findById(record.id))?.state,
      ).toBe('UNKNOWN');
      expect(harness.wallet.entries).toHaveLength(0);
    });

    it('never silently alters a Completed payment', async () => {
      const record = payment({ paymentRef: 'PL-10', state: 'COMPLETED' });
      const harness = await createSettlementHarness([record]);
      const parsed = parseSettlementFile(
        [HEADER, 'PL-10,REF-10,99.99,EGP'].join('\r\n'),
      );

      const result = await harness.resolution.resolve({
        billerCode: 'ELECTROCO',
        businessDate: '2026-12-17',
        settlementFile: settlementFile(),
        parsed,
        payments: [record],
      });

      expect(result.discrepancies).toHaveLength(1);
      expect(
        (await harness.paymentRepository.findById(record.id))?.state,
      ).toBe('COMPLETED');
      expect(
        await harness.paymentRepository.listTransitions(record.id),
      ).toHaveLength(0);
      expect(harness.discrepancyRepository.all()).toHaveLength(1);
    });
  });
});
