import { randomUUID } from 'node:crypto';
import {
  NetCoResultLine,
  NetCoResultReport,
} from '../biller-integration/providers/netco/netco.contract';
import { isBatchBiller } from '../biller-integration/shared/policy/biller-execution.policy';
import {
  fromMinorUnits,
  toMinorUnits,
} from '../biller-integration/shared/money/egp-minor-units';
import { PaymentRecord } from '../payments/payment.contract';
import { PaymentRepository } from '../payments/payment.repository';
import { PaymentTransitionService } from '../payments/payment-transition.service';
import { WalletLedgerPort } from '../wallets/wallet-ledger.port';
import {
  ReconciliationDiscrepancy,
  ReconciliationDiscrepancyReason,
  ReconciliationDiscrepancyRepository,
} from './reconciliation-discrepancy.repository';
import {
  SettlementFileRecord,
  SettlementLine,
  SettlementParseResult,
} from './settlement.contract';

export interface ReconciliationResolutionInput {
  readonly billerCode: string;
  readonly businessDate: string;
  readonly settlementFile?: SettlementFileRecord;
  readonly parsed?: SettlementParseResult;
  readonly netcoResult?: NetCoResultReport;
  readonly payments: readonly PaymentRecord[];
}

export type ReconciliationResolutionAction =
  | 'COMPLETED'
  | 'REFUNDED'
  | 'UNCHANGED'
  | 'DISCREPANCY';

export interface ReconciliationResolutionItem {
  readonly paymentRef: string;
  readonly action: ReconciliationResolutionAction;
  readonly reason: string;
}

export interface ReconciliationResolutionResult {
  readonly items: readonly ReconciliationResolutionItem[];
  readonly completed: readonly string[];
  readonly refunded: readonly string[];
  readonly unchanged: readonly string[];
  readonly discrepancies: readonly ReconciliationDiscrepancy[];
}

export interface ReconciliationResolutionServiceOptions {
  readonly paymentRepository: PaymentRepository;
  readonly transitionService: PaymentTransitionService;
  readonly walletLedger: WalletLedgerPort;
  readonly discrepancyRepository?: ReconciliationDiscrepancyRepository;
  readonly now?: () => Date;
}

/**
 * Resolves Unknown payments only from verified evidence:
 * - a valid settlement file explicitly listing the payment;
 * - a verified NetCo result line;
 * - for live billers, absence from a received valid settlement file.
 *
 * Missing/invalid files never imply non-receipt. Completed payments are only
 * inspected for discrepancies, never transitioned. Re-runs are idempotent.
 */
export class ReconciliationResolutionService {
  private readonly now: () => Date;

  constructor(private readonly options: ReconciliationResolutionServiceOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async resolve(
    input: ReconciliationResolutionInput,
  ): Promise<ReconciliationResolutionResult> {
    const createdAt = this.now();
    const settlementValid = isValidSettlement(input);
    const settlementLines = new Map<string, SettlementLine>(
      settlementValid
        ? input.parsed?.lines.map((line) => [line.paylinkReference, line])
        : [],
    );
    const duplicatedReferences = new Set(
      settlementValid
        ? input.parsed?.duplicates.map(
            (duplicate) => duplicate.line.paylinkReference,
          )
        : [],
    );
    const netcoPaid = new Map(
      (input.netcoResult?.paid ?? []).map((line) => [
        line.paylinkReference,
        line,
      ]),
    );
    const netcoRefused = new Map(
      (input.netcoResult?.refused ?? []).map((line) => [
        line.paylinkReference,
        line,
      ]),
    );

    const items: ReconciliationResolutionItem[] = [];
    const completed: string[] = [];
    const refunded: string[] = [];
    const unchanged: string[] = [];
    const discrepancies: ReconciliationDiscrepancy[] = [];

    const flag = async (
      paylinkReference: string,
      reason: ReconciliationDiscrepancyReason,
      amounts: { paylinkAmount?: string; billerAmount?: string } = {},
    ): Promise<void> => {
      const discrepancy: ReconciliationDiscrepancy = {
        id: randomUUID(),
        settlementFileId: input.settlementFile?.id,
        billerCode: input.billerCode,
        businessDate: input.businessDate,
        paylinkReference,
        reason,
        paylinkAmount: amounts.paylinkAmount,
        billerAmount: amounts.billerAmount,
        currency: 'EGP',
        resolved: false,
        createdAt,
      };
      discrepancies.push(discrepancy);
      await this.options.discrepancyRepository?.save(discrepancy);
      items.push({
        paymentRef: paylinkReference,
        action: 'DISCREPANCY',
        reason,
      });
    };

    for (const candidate of input.payments) {
      const payment = await this.options.paymentRepository.findById(
        candidate.id,
      );
      if (!payment) {
        unchanged.push(candidate.paymentRef);
        continue;
      }

      if (payment.state === 'COMPLETED') {
        const line = settlementLines.get(payment.paymentRef);
        if (settlementValid && !line) {
          await flag(payment.paymentRef, 'MISSING_IN_FILE', {
            paylinkAmount: payment.principalAmount,
          });
        } else if (
          line &&
          !amountsEqual(payment.principalAmount, line.amount)
        ) {
          await flag(payment.paymentRef, 'AMOUNT_MISMATCH', {
            paylinkAmount: payment.principalAmount,
            billerAmount: line.amount,
          });
        } else {
          unchanged.push(payment.paymentRef);
        }
        continue;
      }

      if (payment.state === 'REFUNDED' || payment.state === 'REJECTED') {
        unchanged.push(payment.paymentRef);
        continue;
      }

      if (payment.state === 'FAILED') {
        if (
          confirmedNonReceipt(
            input,
            payment,
            settlementValid,
            settlementLines,
            netcoRefused,
          )
        ) {
          await this.refund(payment);
          refunded.push(payment.paymentRef);
          items.push({
            paymentRef: payment.paymentRef,
            action: 'REFUNDED',
            reason: 'confirmed non-receipt',
          });
        } else {
          unchanged.push(payment.paymentRef);
        }
        continue;
      }

      if (payment.state !== 'UNKNOWN') {
        unchanged.push(payment.paymentRef);
        continue;
      }

      if (duplicatedReferences.has(payment.paymentRef)) {
        await flag(payment.paymentRef, 'DUPLICATE_LINE');
        continue;
      }

      const settlementLine = settlementLines.get(payment.paymentRef);
      if (settlementLine) {
        if (amountsEqual(payment.principalAmount, settlementLine.amount)) {
          await this.complete(payment);
          completed.push(payment.paymentRef);
          items.push({
            paymentRef: payment.paymentRef,
            action: 'COMPLETED',
            reason: 'confirmed by settlement file',
          });
        } else {
          await flag(payment.paymentRef, 'AMOUNT_MISMATCH', {
            paylinkAmount: payment.principalAmount,
            billerAmount: settlementLine.amount,
          });
        }
        continue;
      }

      const paidLine = netcoPaid.get(payment.paymentRef);
      if (paidLine) {
        if (
          paidLine.amountPiasters !== undefined &&
          !amountsEqual(
            payment.principalAmount,
            fromMinorUnits(paidLine.amountPiasters),
          )
        ) {
          await flag(payment.paymentRef, 'AMOUNT_MISMATCH', {
            paylinkAmount: payment.principalAmount,
            billerAmount: fromMinorUnits(paidLine.amountPiasters),
          });
          continue;
        }
        await this.complete(payment);
        completed.push(payment.paymentRef);
        items.push({
          paymentRef: payment.paymentRef,
          action: 'COMPLETED',
          reason: 'confirmed by NetCo result file',
        });
        continue;
      }

      if (netcoRefused.has(payment.paymentRef)) {
        await this.refund(payment);
        refunded.push(payment.paymentRef);
        items.push({
          paymentRef: payment.paymentRef,
          action: 'REFUNDED',
          reason: 'NetCo result file confirmed non-receipt',
        });
        continue;
      }

      if (settlementValid && !isBatchBiller(input.billerCode)) {
        await this.refund(payment);
        refunded.push(payment.paymentRef);
        items.push({
          paymentRef: payment.paymentRef,
          action: 'REFUNDED',
          reason: 'absent from received valid settlement file',
        });
        continue;
      }

      unchanged.push(payment.paymentRef);
      items.push({
        paymentRef: payment.paymentRef,
        action: 'UNCHANGED',
        reason: 'no verified evidence',
      });
    }

    return { items, completed, refunded, unchanged, discrepancies };
  }

  private async complete(payment: PaymentRecord): Promise<void> {
    await this.options.transitionService.transition({
      paymentId: payment.id,
      toState: 'COMPLETED',
      trigger: 'settlement-confirmed-paid',
    });
  }

  private async refund(payment: PaymentRecord): Promise<void> {
    if (payment.state === 'UNKNOWN') {
      await this.options.transitionService.transition({
        paymentId: payment.id,
        toState: 'FAILED',
        trigger: 'settlement-confirmed-non-receipt',
        reason: 'confirmed non-receipt',
      });
    }
    await this.options.transitionService.transition({
      paymentId: payment.id,
      toState: 'REFUNDED',
      trigger: 'refund-release',
    });
    await this.options.walletLedger.post({
      paymentRef: payment.paymentRef,
      type: 'RELEASE',
      amount: payment.totalAmount,
      currency: 'EGP',
    });
  }
}

function isValidSettlement(input: ReconciliationResolutionInput): boolean {
  return (
    input.settlementFile !== undefined &&
    (input.settlementFile.status === 'RECEIVED' ||
      input.settlementFile.status === 'PROCESSED') &&
    input.parsed !== undefined &&
    input.parsed.isValid
  );
}

function confirmedNonReceipt(
  input: ReconciliationResolutionInput,
  payment: PaymentRecord,
  settlementValid: boolean,
  settlementLines: ReadonlyMap<string, SettlementLine>,
  netcoRefused: ReadonlyMap<string, NetCoResultLine>,
): boolean {
  if (netcoRefused.has(payment.paymentRef)) {
    return true;
  }
  return (
    settlementValid &&
    !isBatchBiller(input.billerCode) &&
    !settlementLines.has(payment.paymentRef)
  );
}

function amountsEqual(left: string, right: string): boolean {
  try {
    return toMinorUnits(left) === toMinorUnits(right);
  } catch {
    return false;
  }
}
