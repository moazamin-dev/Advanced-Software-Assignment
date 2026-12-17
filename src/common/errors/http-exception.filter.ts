import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Inject,
  Optional,
} from '@nestjs/common';
import { ActorType, AuditAction, Role } from '../contracts/enums';
import type { DeniedAccessAuditor } from '../contracts/ports';
import { DENIED_ACCESS_AUDITOR } from '../contracts/tokens';
import type { AuthenticatedActor } from '../contracts/views';
import { mapExceptionToErrorResponse } from './errors';

interface RequestWithActor {
  method?: string;
  url?: string;
  user?: AuthenticatedActor;
}

interface HttpResponse {
  status(code: number): { json(body: unknown): void };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(
    @Optional()
    @Inject(DENIED_ACCESS_AUDITOR)
    private readonly auditor?: DeniedAccessAuditor,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<HttpResponse>();
    const request = ctx.getRequest<RequestWithActor>();

    const body = mapExceptionToErrorResponse(exception);

    if (
      this.auditor &&
      (body.statusCode === HttpStatus.UNAUTHORIZED || body.statusCode === HttpStatus.FORBIDDEN)
    ) {
      const actor = request?.user;
      const actorType = actor ? roleToActorType(actor.role) : ActorType.SYSTEM;

      void this.auditor
        .record({
          actor: { id: actor?.accountId ?? null, type: actorType },
          action: AuditAction.accessDenied,
          targetTable: 'http_endpoints',
          targetId: `${request?.method ?? 'UNKNOWN'} ${request?.url ?? ''}`.slice(0, 64),
          reason: body.message,
        })
        .catch(() => undefined);
    }

    response.status(body.statusCode).json(body);
  }
}

function roleToActorType(role: Role): ActorType {
  switch (role) {
    case Role.CUSTOMER:
      return ActorType.CUSTOMER;
    case Role.AGENT:
      return ActorType.AGENT;
    case Role.ADMIN:
      return ActorType.ADMIN;
    case Role.SUPPORT:
      return ActorType.SUPPORT;
    case Role.FINANCE_ANALYST:
      return ActorType.FINANCE_ANALYST;
    case Role.AUDITOR:
      return ActorType.AUDITOR;
    default:
      return ActorType.SYSTEM;
  }
}
