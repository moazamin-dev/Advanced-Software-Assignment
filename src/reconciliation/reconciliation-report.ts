import { fromMinorUnits } from '../biller-integration/shared/money/egp-minor-units';
import {
  ReconciliationDiscrepancyReason,
} from './reconciliation-discrepancy.repository';
import {
  ReconciliationFileStatus,
  SettlementMatchingResult,
} from './reconciliation.matching.service';

export interface ReconciliationReportInput {
  readonly businessDate: string;
  readonly results: readonly SettlementMatchingResult[];
  readonly generatedAt?: Date;
}

export interface BillerReconciliationSummary {
  readonly billerCode: string;
  readonly businessDate: string;
  readonly fileStatus: ReconciliationFileStatus;
  readonly matchedCount: number;
  readonly matchedTotal: string;
  readonly matchedTotalPiasters: number;
  readonly discrepancyCount: number;
  readonly mismatchCount: number;
  readonly duplicateCount: number;
  readonly missingInPaylinkCount: number;
  readonly missingInFileCount: number;
  readonly unresolvedUnknownCount: number;
  readonly unresolvedCount: number;
}

export interface ReconciliationReport {
  readonly businessDate: string;
  readonly generatedAt: Date;
  readonly summaries: readonly BillerReconciliationSummary[];
}

interface MutableSummary {
  billerCode: string;
  businessDate: string;
  fileStatus: ReconciliationFileStatus;
  matchedCount: number;
  matchedTotalPiasters: number;
  discrepancyCount: number;
  mismatchCount: number;
  duplicateCount: number;
  missingInPaylinkCount: number;
  missingInFileCount: number;
  unresolvedUnknownCount: number;
  unresolvedCount: number;
}

const FILE_STATUS_RANK: Readonly<Record<ReconciliationFileStatus, number>> = {
  RECEIVED: 0,
  PROCESSED: 1,
  DUPLICATE: 2,
  INVALID: 3,
  MISSING: 4,
};

/** Aggregates matching results into per-biller operational summaries. */
export function buildReconciliationReport(
  input: ReconciliationReportInput,
): ReconciliationReport {
  const byBiller = new Map<string, MutableSummary>();

  for (const result of input.results) {
    const summary = byBiller.get(result.billerCode) ?? {
      billerCode: result.billerCode,
      businessDate: result.businessDate,
      fileStatus: result.fileStatus,
      matchedCount: 0,
      matchedTotalPiasters: 0,
      discrepancyCount: 0,
      mismatchCount: 0,
      duplicateCount: 0,
      missingInPaylinkCount: 0,
      missingInFileCount: 0,
      unresolvedUnknownCount: 0,
      unresolvedCount: 0,
    };

    if (
      FILE_STATUS_RANK[result.fileStatus] >
      FILE_STATUS_RANK[summary.fileStatus]
    ) {
      summary.fileStatus = result.fileStatus;
    }
    summary.matchedCount += result.matchedCount;
    summary.matchedTotalPiasters += result.matchedTotalPiasters;
    summary.discrepancyCount += result.discrepancies.length;
    summary.unresolvedCount += result.discrepancies.filter(
      (item) => !item.resolved,
    ).length;

    for (const discrepancy of result.discrepancies) {
      increment(summary, discrepancy.reason);
    }

    byBiller.set(result.billerCode, summary);
  }

  const summaries: BillerReconciliationSummary[] = [...byBiller.values()].map(
    (summary) => ({
      ...summary,
      matchedTotal: fromMinorUnits(summary.matchedTotalPiasters),
    }),
  );

  return {
    businessDate: input.businessDate,
    generatedAt: input.generatedAt ?? new Date(),
    summaries,
  };
}

function increment(
  summary: MutableSummary,
  reason: ReconciliationDiscrepancyReason,
): void {
  switch (reason) {
    case 'AMOUNT_MISMATCH':
      summary.mismatchCount += 1;
      break;
    case 'DUPLICATE_LINE':
      summary.duplicateCount += 1;
      break;
    case 'MISSING_IN_PAYLINK':
      summary.missingInPaylinkCount += 1;
      break;
    case 'MISSING_IN_FILE':
      summary.missingInFileCount += 1;
      break;
    case 'UNRESOLVED_UNKNOWN':
      summary.unresolvedUnknownCount += 1;
      break;
    case 'CONFLICTING_CALLBACK':
      break;
  }
}
