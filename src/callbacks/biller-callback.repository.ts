import { TopUpNetCallbackOutcome } from './topupnet-callback.contract';

export type CallbackDiscrepancyReason = 'CONFLICTING_CALLBACK';

/** Immutable record of a verified callback that was correlated by reference. */
export interface BillerCallbackRecord {
  readonly id: string;
  readonly paylinkReference: string;
  readonly billerCode: string;
  readonly outcome: TopUpNetCallbackOutcome;
  readonly billerReference?: string;
  readonly transactionId?: string;
  readonly sanitizedPayload: Readonly<Record<string, string>>;
  readonly receivedAt: Date;
}

/** A callback that disagreed with an already-final outcome. */
export interface BillerCallbackDiscrepancy {
  readonly id: string;
  readonly paylinkReference: string;
  readonly reason: CallbackDiscrepancyReason;
  readonly existingOutcome?: TopUpNetCallbackOutcome;
  readonly incomingOutcome: TopUpNetCallbackOutcome;
  readonly recordedAt: Date;
}

export interface BillerCallbackRepository {
  findByPaylinkReference(
    paylinkReference: string,
  ): Promise<BillerCallbackRecord | undefined>;
  save(record: BillerCallbackRecord): Promise<void>;
  recordDiscrepancy(discrepancy: BillerCallbackDiscrepancy): Promise<void>;
  listDiscrepancies(
    paylinkReference?: string,
  ): Promise<readonly BillerCallbackDiscrepancy[]>;
}
