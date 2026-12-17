import {
  ReconciliationDiscrepancy,
  ReconciliationDiscrepancyRepository,
} from '../reconciliation-discrepancy.repository';

/** In-memory discrepancy store for matching/report TDD. */
export class InMemoryReconciliationDiscrepancyRepository
  implements ReconciliationDiscrepancyRepository
{
  private readonly items = new Map<string, ReconciliationDiscrepancy>();

  async save(discrepancy: ReconciliationDiscrepancy): Promise<void> {
    this.items.set(discrepancy.id, discrepancy);
  }

  async listByFile(
    settlementFileId: string,
  ): Promise<readonly ReconciliationDiscrepancy[]> {
    return [...this.items.values()].filter(
      (item) => item.settlementFileId === settlementFileId,
    );
  }

  async listByBiller(
    billerCode: string,
  ): Promise<readonly ReconciliationDiscrepancy[]> {
    return [...this.items.values()].filter(
      (item) => item.billerCode === billerCode,
    );
  }

  async markResolved(id: string): Promise<void> {
    const item = this.items.get(id);
    if (item) {
      this.items.set(id, { ...item, resolved: true });
    }
  }

  all(): readonly ReconciliationDiscrepancy[] {
    return [...this.items.values()];
  }
}
