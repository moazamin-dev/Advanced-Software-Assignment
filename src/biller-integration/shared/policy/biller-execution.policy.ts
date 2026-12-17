import { BillerCode } from '../../contracts';

/**
 * Execution policy differences between live billers and NetCo's daily CSV
 * batch. Live billers are bounded by the 10 s timeout and can be re-queried;
 * NetCo stays held until its batch is uploaded and resolved by file.
 */

export type BillerExecutionPhase =
  | 'PENDING'
  | 'INDETERMINATE'
  | 'COMPLETED'
  | 'FAILED';

export const NETCO_BILLER_CODE = 'NETCO';

/** True for NetCo, the batch-only biller (case-insensitive). */
export function isBatchBiller(billerCode: BillerCode): boolean {
  return billerCode.trim().toUpperCase() === NETCO_BILLER_CODE;
}

/** The 10 s live timeout applies to every biller except the batch biller. */
export function liveTimeoutApplies(billerCode: BillerCode): boolean {
  return !isBatchBiller(billerCode);
}

/** Re-query only helps live adapters while the outcome is unresolved. */
export function requeryApplies(
  billerCode: BillerCode,
  phase: BillerExecutionPhase,
): boolean {
  return !isBatchBiller(billerCode) && isUnresolved(phase);
}

/** NetCo payments stay held until the batch upload resolves them. */
export function batchPaymentStaysHeldUntilUpload(
  billerCode: BillerCode,
  phase: BillerExecutionPhase,
): boolean {
  return isBatchBiller(billerCode) && isUnresolved(phase);
}

function isUnresolved(phase: BillerExecutionPhase): boolean {
  return phase === 'PENDING' || phase === 'INDETERMINATE';
}
