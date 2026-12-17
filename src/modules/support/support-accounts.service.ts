import { Inject, Injectable } from '@nestjs/common';
import { AccountStatus } from '../../common/contracts/enums';
import type { AccountQueryPort, AccountStatusPort, TransactionRunner } from '../../common/contracts/ports';
import { ACCOUNT_QUERY_PORT, ACCOUNT_STATUS_PORT, TRANSACTION_RUNNER } from '../../common/contracts/tokens';
import type { AuthenticatedActor, Id } from '../../common/contracts/views';
import { ValidationError } from '../../common/errors/errors';

@Injectable()
export class SupportAccountsService {
  constructor(
    @Inject(ACCOUNT_STATUS_PORT) private readonly accounts: AccountStatusPort,
    @Inject(ACCOUNT_QUERY_PORT) private readonly accountQuery: AccountQueryPort,
    @Inject(TRANSACTION_RUNNER) private readonly tx: TransactionRunner,
  ) {}

  async block(actor: AuthenticatedActor, accountId: Id, reason: string) {
    const trimmed = reason?.trim();
    if (!trimmed) throw new ValidationError('Reason is required');
    return this.tx.run(async (m) => {
      const current = await this.accountQuery.findById(accountId, m);
      if (current?.status === AccountStatus.BLOCKED) {
        return current;
      }
      return this.accounts.block(actor, accountId, trimmed, undefined, AccountStatus.BLOCKED, m);
    });
  }

  async unblock(actor: AuthenticatedActor, accountId: Id, reason: string) {
    const trimmed = reason?.trim();
    if (!trimmed) throw new ValidationError('Reason is required');
    return this.accounts.unblock(actor, accountId, trimmed);
  }
}
