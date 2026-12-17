import { randomUUID } from 'node:crypto';
import {
  fromMinorUnits,
  toMinorUnits,
} from '../biller-integration/shared/money/egp-minor-units';
import { PaymentRecord } from '../payments/payment.contract';
import {
  ReconciliationDiscrepancy,
  ReconciliationDiscrepancyReason,
  ReconciliationDiscrepancyRepository,
} from './reconciliation-discrepancy.repository';
import {
  SettlementFileRecord,
  SettlementParseResult,
} from './settlement.contract';
import { SettlementFileStatus } from './settlement.contract';

export type ReconciliationFileStatus =
  | SettlementFileStatus
  | 'MISSING';

export interface MatchedSettlementLine {
  readonly paylinkReference: string;
  readonly paymentId: string;
  readonly amount: string;
  readonly amountPiasters: number;
}

export interface SettlementMatchInput {
  readonly billerCode: string;
  readonly businessDate: string;
  readonly settlementFile?: SettlementFileRecord;
  readonly parsed: SettlementParseResult;
  readonly payments: readonly PaymentRecord[];
}

export interface SettlementMatchingResult {
  readonly billerCode: string;
  readonly businessDate: string;
  readonly settlementFileId?: string;
  readonly fileStatus: ReconciliationFileStatus;
  readonly matched: readonly MatchedSettlementLine[];
  readonly matchedCount: number;
  readonly matchedTotal: string;
  readonly matchedTotalPiasters: number;
  readonly discrepancies: readonly ReconciliationDiscrepancy[];
}

/**
 * Matches settlement lines to PayLink payments strictly by reference. It only
 * reads payments and records discrepancies; it never transitions or saves one.
 */
export class ReconciliationMatchingService {
  private readonly now: () => Date;

  constructor(
    private readonly discrepancyRepository: ReconciliationDiscrepancyRepository,
    now: () => Date = () => new Date(),
  ) {
    this.now = now;
  }

  async match(
    input: SettlementMatchInput,
  ): Promise<SettlementMatchingResult> {
    const fileStatus = resolveFileStatus(input);
    const matched: MatchedSettlementLine[] = [];
    const discrepancies: ReconciliationDiscrepancy[] = [];
    const createdAt = this.now();

    const add = (
      reason: ReconciliationDiscrepancyReason,
      paylinkReference: string,
      amounts: { paylinkAmount?: string; billerAmount?: string } = {},
    ): void => {
      discrepancies.push({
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
      });
    };

    if (fileStatus === 'RECEIVED') {
      const paymentsByReference = new Map(
        input.payments.map((payment) => [payment.paymentRef, payment]),
      );
      const referencedLines = new Set(
        input.parsed.lines.map((line) => line.paylinkReference),
      );

      for (const line of input.parsed.lines) {
        const payment = paymentsByReference.get(line.paylinkReference);

        if (!payment) {
          add('MISSING_IN_PAYLINK', line.paylinkReference, {
            billerAmount: line.amount,
          });
          continue;
        }

        if (payment.state !== 'COMPLETED') {
          add('UNRESOLVED_UNKNOWN', line.paylinkReference, {
            paylinkAmount: payment.principalAmount,
            billerAmount: line.amount,
          });
          continue;
        }

        const paylinkPiasters = safeMinorUnits(payment.principalAmount);
        if (paylinkPiasters !== line.amountPiasters) {
          add('AMOUNT_MISMATCH', line.paylinkReference, {
            paylinkAmount: payment.principalAmount,
            billerAmount: line.amount,
          });
          continue;
        }

        matched.push({
          paylinkReference: line.paylinkReference,
          paymentId: payment.id,
          amount: line.amount,
          amountPiasters: line.amountPiasters,
        });
      }

      for (const duplicate of input.parsed.duplicates) {
        add('DUPLICATE_LINE', duplicate.line.paylinkReference, {
          billerAmount: duplicate.line.amount,
        });
      }

      for (const payment of input.payments) {
        if (
          payment.state === 'COMPLETED' &&
          !referencedLines.has(payment.paymentRef)
        ) {
          add('MISSING_IN_FILE', payment.paymentRef, {
            paylinkAmount: payment.principalAmount,
          });
        }
      }
    }

    for (const discrepancy of discrepancies) {
      await this.discrepancyRepository.save(discrepancy);
    }

    const matchedTotalPiasters = matched.reduce(
      (total, line) => total + line.amountPiasters,
      0,
    );

    return {
      billerCode: input.billerCode,
      businessDate: input.businessDate,
      settlementFileId: input.settlementFile?.id,
      fileStatus,
      matched,
      matchedCount: matched.length,
      matchedTotal: fromMinorUnits(matchedTotalPiasters),
      matchedTotalPiasters,
      discrepancies,
    };
  }
}

function resolveFileStatus(
  input: SettlementMatchInput,
): ReconciliationFileStatus {
  if (!input.settlementFile) {
    return 'MISSING';
  }
  if (input.settlementFile.status === 'INVALID' || !input.parsed.isValid) {
    return 'INVALID';
  }
  return input.settlementFile.status;
}

function safeMinorUnits(amount: string): number | undefined {
  try {
    return toMinorUnits(amount);
  } catch {
    return undefined;
  }
}
