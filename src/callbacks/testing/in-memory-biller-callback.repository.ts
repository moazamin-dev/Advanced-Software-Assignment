import {
  BillerCallbackDiscrepancy,
  BillerCallbackRecord,
  BillerCallbackRepository,
} from '../biller-callback.repository';

/** In-memory callback log + discrepancy store for callback TDD. */
export class InMemoryBillerCallbackRepository
  implements BillerCallbackRepository
{
  private readonly callbacks = new Map<string, BillerCallbackRecord>();
  private readonly discrepancies: BillerCallbackDiscrepancy[] = [];

  async findByPaylinkReference(
    paylinkReference: string,
  ): Promise<BillerCallbackRecord | undefined> {
    return this.callbacks.get(paylinkReference);
  }

  async save(record: BillerCallbackRecord): Promise<void> {
    this.callbacks.set(record.paylinkReference, record);
  }

  async recordDiscrepancy(
    discrepancy: BillerCallbackDiscrepancy,
  ): Promise<void> {
    this.discrepancies.push(discrepancy);
  }

  async listDiscrepancies(
    paylinkReference?: string,
  ): Promise<readonly BillerCallbackDiscrepancy[]> {
    return paylinkReference
      ? this.discrepancies.filter(
          (item) => item.paylinkReference === paylinkReference,
        )
      : [...this.discrepancies];
  }

  all(): readonly BillerCallbackRecord[] {
    return [...this.callbacks.values()];
  }
}
