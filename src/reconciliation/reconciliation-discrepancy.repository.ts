/** Reconciliation discrepancy records and persistence port. */

export type ReconciliationDiscrepancyReason =
  | 'AMOUNT_MISMATCH'
  | 'MISSING_IN_PAYLINK'
  | 'MISSING_IN_FILE'
  | 'DUPLICATE_LINE'
  | 'UNRESOLVED_UNKNOWN'
  | 'CONFLICTING_CALLBACK';

export interface ReconciliationDiscrepancy {
  readonly id: string;
  readonly settlementFileId?: string;
  readonly billerCode: string;
  readonly businessDate: string;
  readonly paylinkReference: string;
  readonly reason: ReconciliationDiscrepancyReason;
  readonly paylinkAmount?: string;
  readonly billerAmount?: string;
  readonly currency: 'EGP';
  readonly resolved: boolean;
  readonly createdAt: Date;
}

export interface ReconciliationDiscrepancyRepository {
  save(discrepancy: ReconciliationDiscrepancy): Promise<void>;
  listByFile(
    settlementFileId: string,
  ): Promise<readonly ReconciliationDiscrepancy[]>;
  listByBiller(
    billerCode: string,
  ): Promise<readonly ReconciliationDiscrepancy[]>;
  markResolved(id: string): Promise<void>;
}
