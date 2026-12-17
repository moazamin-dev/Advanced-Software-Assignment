import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { TransactionRunner } from '../common/contracts/ports';

const RETRYABLE_SQLSTATES = new Set(['40001', '40P01']);

@Injectable()
export class SerializableTransactionRunner implements TransactionRunner {
  private readonly logger = new Logger(SerializableTransactionRunner.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly maxAttempts = 4,
  ) {}

  async run<T>(
    work: (manager: EntityManager) => Promise<T>,
    options?: { retries?: number },
  ): Promise<T> {
    const attemptsLimit = Math.max(1, options?.retries ?? this.maxAttempts);

    for (let attempt = 1; attempt <= attemptsLimit; attempt += 1) {
      try {
        return await this.dataSource.transaction('SERIALIZABLE', work);
      } catch (error) {
        if (!this.isRetryable(error) || attempt >= attemptsLimit) {
          if (attempt > 1) {
            this.logger.warn(`Serializable transaction failed after ${attempt} attempts`);
          }
          throw error;
        }
        await this.backoff(attempt);
      }
    }

    throw new Error('Unreachable transaction retry state');
  }

  private isRetryable(error: unknown): boolean {
    if (error instanceof QueryFailedError) {
      const driverError = error.driverError as { code?: string } | undefined;
      return driverError?.code !== undefined && RETRYABLE_SQLSTATES.has(driverError.code);
    }
    const maybeCode = (error as { code?: string } | undefined)?.code;
    return maybeCode !== undefined && RETRYABLE_SQLSTATES.has(maybeCode);
  }

  private async backoff(attempt: number): Promise<void> {
    const baseMs = Math.min(25 * Math.pow(2, attempt - 1), 250);
    const jitterMs = Math.floor(Math.random() * 25);
    await new Promise((resolve) => setTimeout(resolve, baseMs + jitterMs));
  }
}
