import { Inject, Injectable } from '@nestjs/common';
import { AuditAction } from '../../common/contracts/enums';
import type { AuditWriter } from '../../common/contracts/ports';
import { AUDIT_WRITER, SUPPORT_PAYMENTS_REPOSITORY } from '../../common/contracts/tokens';
import type { AuthenticatedActor, SupportPaymentHistoryView } from '../../common/contracts/views';
import { PaymentReferenceAmbiguousError, PaymentReferenceNotFoundError } from '../../common/errors/errors';
import { SupportPaymentsRepository } from './support-payments.repository';

function actorRef(actor: AuthenticatedActor) { return { id: actor.accountId, type: actor.role as any }; }

@Injectable()
export class SupportPaymentsService {
  constructor(
    @Inject(SUPPORT_PAYMENTS_REPOSITORY) private readonly repo: SupportPaymentsRepository,
    @Inject(AUDIT_WRITER) private readonly audit: AuditWriter,
  ) {}

  async getByReference(actor: AuthenticatedActor, reference: string): Promise<SupportPaymentHistoryView> {
    try {
      const result = await this.repo.findByReference(reference);
      if (!result) throw new PaymentReferenceNotFoundError();
      await this.audit.write({
        actor: actorRef(actor),
        action: AuditAction.supportPaymentViewed,
        targetTable: 'payments',
        targetId: String((result.payment as any).payment_ref ?? reference),
        reference: String((result.payment as any).payment_ref ?? reference),
        reason: 'support payment lookup',
      });
      return result;
    } catch (err: any) {
      if (err?.code === 'AMBIGUOUS') throw new PaymentReferenceAmbiguousError();
      throw err;
    }
  }
}
