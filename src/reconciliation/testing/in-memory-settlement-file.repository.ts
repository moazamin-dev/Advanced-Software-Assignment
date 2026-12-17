import { SettlementFileRecord } from '../settlement.contract';

/** In-memory settlement metadata store for reconciliation TDD. */
export class InMemorySettlementFileRepository {
  private readonly byId = new Map<string, SettlementFileRecord>();
  private readonly byHash = new Map<string, SettlementFileRecord>();

  async save(record: SettlementFileRecord): Promise<void> {
    this.byId.set(record.id, record);
    this.byHash.set(record.fileHash, record);
  }

  async findById(id: string): Promise<SettlementFileRecord | undefined> {
    return this.byId.get(id);
  }

  async findByHash(
    fileHash: string,
  ): Promise<SettlementFileRecord | undefined> {
    return this.byHash.get(fileHash);
  }

  async listByBiller(
    billerCode: string,
  ): Promise<readonly SettlementFileRecord[]> {
    return [...this.byId.values()].filter(
      (record) => record.billerCode === billerCode,
    );
  }

  all(): readonly SettlementFileRecord[] {
    return [...this.byId.values()];
  }
}
