import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../common/contracts/enums';
import type { AccountQueryPort } from '../../common/contracts/ports';
import { ACCOUNT_QUERY_PORT } from '../../common/contracts/tokens';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { ForbiddenError, UnauthenticatedError } from '../../common/errors/errors';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../../common/security/security';
import { TokenService } from './token.service';

interface RequestWithActor {
  user?: AuthenticatedActor;
  header(name: string): string | undefined;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    @Inject(ACCOUNT_QUERY_PORT)
    private readonly accounts: AccountQueryPort,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = ctx.switchToHttp().getRequest<RequestWithActor>();
    const authHeader = request.header('authorization') ?? request.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthenticatedError('Missing Bearer token');
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      throw new UnauthenticatedError('Missing Bearer token');
    }

    const claims = await this.tokens.verifyAccessToken(rawToken);
    const account = await this.accounts.findById(claims.sub);
    if (!account) {
      throw new UnauthenticatedError('Account no longer exists');
    }

    request.user = {
      accountId: account.id,
      role: account.role,
      tokenId: claims.jti,
      tokenVersion: claims.ver,
    };

    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = ctx.switchToHttp().getRequest<RequestWithActor>();
    const actor = request.user;
    if (!actor || !requiredRoles.includes(actor.role)) {
      throw new ForbiddenError('Insufficient role permissions');
    }
    return true;
  }
}
