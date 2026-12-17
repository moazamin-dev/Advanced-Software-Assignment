import { SettlementFileRecord } from './settlement.contract';

/** Persistence port for settlement-file metadata and diagnostics. */
export interface SettlementFileRepository {
  save(record: SettlementFileRecord): Promise<void>;
  findById(id: string): Promise<SettlementFileRecord | undefined>;
  findByHash(fileHash: string): Promise<SettlementFileRecord | undefined>;
  listByBiller(
    billerCode: string,
  ): Promise<readonly SettlementFileRecord[]>;
}
