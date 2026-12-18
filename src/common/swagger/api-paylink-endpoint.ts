import { applyDecorators } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
} from '@nestjs/swagger';
import { ApiErrorResponseDto } from './api-docs';

export const PAYLINK_BEARER_AUTH = 'bearer';

export interface ApiPaylinkEndpointOptions {
  summary: string;
  description?: string;
  /** 'public' documents an unauthenticated route; 'bearer' requires a JWT. */
  auth: 'public' | { bearer: true; roles?: string[] };
  /** HTTP error statuses to document with the standard error envelope. */
  errors?: Array<400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503>;
  successStatus?: number;
  successDescription?: string;
}

const ERROR_DESCRIPTIONS: Record<number, string> = {
  400: 'Bad request / validation error. Returns the standard error envelope (code, message, details).',
  401: 'Unauthenticated. Missing, invalid, or expired bearer token.',
  403: 'Forbidden. Authenticated but not allowed (role, ownership, blocked/locked account, velocity block).',
  404: 'Resource not found.',
  409: 'Conflict. Duplicate/idempotency conflict, invalid state transition, insufficient funds, or business-rule conflict.',
  422: 'Unprocessable entity. Request was understood but could not be completed (e.g. payment rejected).',
  429: 'Too many requests / rate-limited (OTP resend/attempt limits).',
  500: 'Internal server error.',
  503: 'Service unavailable (upstream biller/integration unavailable).',
};

function authDescription(auth: ApiPaylinkEndpointOptions['auth']): string {
  if (auth === 'public') {
    return 'Authentication: public (no bearer token required).';
  }
  const roles = auth.roles?.length ? ` Allowed roles: ${auth.roles.join(', ')}.` : '';
  return `Authentication: Bearer JWT required.${roles}`;
}

/**
 * Reusable Swagger decorator for PayLink endpoints.
 * Documents summary, auth/role notes, and standard error envelope responses.
 */
export function ApiPaylinkEndpoint(options: ApiPaylinkEndpointOptions) {
  const errors = options.errors ?? [];
  const descriptionParts = [options.description?.trim(), authDescription(options.auth)].filter(
    (part): part is string => Boolean(part && part.length > 0),
  );

  const decorators = [
    ApiOperation({
      summary: options.summary,
      description: descriptionParts.join('\n\n'),
    }),
    ...errors.map((status) =>
      ApiResponse({
        status,
        description: ERROR_DESCRIPTIONS[status] ?? `Error ${status}.`,
        type: ApiErrorResponseDto,
      }),
    ),
  ];

  if (options.auth !== 'public') {
    decorators.push(ApiBearerAuth(PAYLINK_BEARER_AUTH));
  }

  if (options.successStatus && options.successDescription) {
    decorators.push(ApiResponse({ status: options.successStatus, description: options.successDescription }));
  }

  return applyDecorators(...decorators);
}
