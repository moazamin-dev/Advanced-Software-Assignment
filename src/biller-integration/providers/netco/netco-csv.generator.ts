import { encodeCsv } from '../../shared/csv/csv.codec';
import { NetCoBatchEntry } from './netco.contract';

export const NETCO_BATCH_HEADER = [
  'paylinkReference',
  'quoteId',
  'subscriberIdentifier',
  'amountPiasters',
  'currency',
  'createdAt',
] as const;

/** Builds the daily CSV upload from queued batch entries. */
export function generateNetCoBatch(
  entries: readonly NetCoBatchEntry[],
): string {
  return encodeCsv([
    NETCO_BATCH_HEADER,
    ...entries.map((entry) => [
      entry.paylinkReference,
      entry.quoteId,
      entry.subscriberIdentifier,
      String(entry.amountPiasters),
      entry.currency,
      entry.createdAt,
    ]),
  ]);
}
