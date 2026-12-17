import { createHash, randomUUID } from 'node:crypto';
import {
  SettlementFileRecord,
  SettlementParseResult,
} from './settlement.contract';
import { SettlementFileRepository } from './settlement-file.repository';
import { parseSettlementFile } from './settlement-file.parser';

export interface SettlementIngestionInput {
  readonly billerCode: string;
  readonly businessDate: string;
  readonly content?: string;
  readonly receivedAt?: Date;
}

export interface SettlementIngestionResult {
  readonly file: SettlementFileRecord;
  readonly parsed: SettlementParseResult;
  readonly duplicateFile: boolean;
}

/**
 * Ingests settlement files only. It never mutates payment state: an invalid
 * or missing file is recorded as such and cannot imply non-receipt by itself.
 */
export class SettlementIngestionService {
  private readonly now: () => Date;

  constructor(
    private readonly repository: SettlementFileRepository,
    now: () => Date = () => new Date(),
  ) {
    this.now = now;
  }

  async ingest(
    input: SettlementIngestionInput,
  ): Promise<SettlementIngestionResult> {
    const missing = input.content === undefined;
    const hashInput = missing
      ? `MISSING:${input.billerCode}:${input.businessDate}`
      : input.content;
    const fileHash = createHash('sha256')
      .update(hashInput, 'utf8')
      .digest('hex');
    const parsed: SettlementParseResult = missing
      ? {
          lines: [],
          duplicates: [],
          malformed: [],
          errors: ['Settlement file was not received'],
          isValid: false,
        }
      : parseSettlementFile(input.content as string);

    const existing = await this.repository.findByHash(fileHash);
    if (existing) {
      return { file: existing, parsed, duplicateFile: true };
    }

    const file: SettlementFileRecord = {
      id: randomUUID(),
      billerCode: input.billerCode,
      businessDate: input.businessDate,
      fileHash,
      status: parsed.isValid ? 'RECEIVED' : 'INVALID',
      lineCount: parsed.lines.length,
      duplicateLineCount: parsed.duplicates.length,
      malformedLineCount: parsed.malformed.length,
      receivedAt: input.receivedAt ?? this.now(),
      errors: parsed.errors,
    };
    await this.repository.save(file);

    return { file, parsed, duplicateFile: false };
  }
}
