import { ArgumentsHost, BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { AuditAction } from '@app/common/contracts/enums';
import { ErrorCode, ValidationError } from '@app/common/errors/errors';
import { HttpExceptionFilter } from '@app/common/errors/http-exception.filter';
import { anAuthActor, FakeDeniedAccessAuditor } from '../../support/test-support';

describe('HttpExceptionFilter', () => {
  function createHost(actor = anAuthActor()) {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const req = { method: 'GET', url: '/wallets/me', user: actor };

    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => req,
      }),
    } as unknown as ArgumentsHost;

    return { host, status, json };
  }

  it('maps domain errors cleanly without leaking stack traces', () => {
    const auditor = new FakeDeniedAccessAuditor();
    const filter = new HttpExceptionFilter(auditor);
    const { host, status, json } = createHost();

    filter.catch(new ValidationError('Invalid input', [{ field: 'amount', message: 'bad' }]), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      code: ErrorCode.VALIDATION_FAILED,
      message: 'Invalid input',
      details: [{ field: 'amount', message: 'bad' }],
    });
  });

  it('forwards validation pipe field details', () => {
    const filter = new HttpExceptionFilter();
    const { host, status, json } = createHost();

    filter.catch(new BadRequestException(['mobile must be valid']), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      code: ErrorCode.VALIDATION_FAILED,
      message: 'Validation failed',
      details: [{ field: 'body', message: 'mobile must be valid' }],
    });
  });

  it('labels 503 as SERVICE_UNAVAILABLE instead of INTERNAL_ERROR', () => {
    const filter = new HttpExceptionFilter();
    const { host, status, json } = createHost();

    filter.catch(new ServiceUnavailableException('Biller unavailable: NETCO'), host);

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({
      statusCode: 503,
      code: ErrorCode.SERVICE_UNAVAILABLE,
    }));
  });

  it('maps auth and unknown errors safely', () => {
    const filter = new HttpExceptionFilter();
    const { host, status, json } = createHost();

    filter.catch(new Error('SELECT * FROM accounts WHERE secret=123'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      code: ErrorCode.INTERNAL_ERROR,
      message: 'Internal server error',
    });
  });

  it('audits 401/403 denials without altering the HTTP response even if audit fails', async () => {
    const auditor = new FakeDeniedAccessAuditor();
    auditor.shouldFail = true;
    const filter = new HttpExceptionFilter(auditor);
    const { host, status, json } = createHost();

    filter.catch(new ForbiddenException('Forbidden resource'), host);
    await Promise.resolve();

    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith({
      statusCode: 403,
      code: ErrorCode.FORBIDDEN,
      message: 'Forbidden resource',
    });

    auditor.shouldFail = false;
    filter.catch(new ForbiddenException('Denied again'), host);
    expect(auditor.events).toHaveLength(1);
    expect(auditor.events[0].action).toBe(AuditAction.accessDenied);
  });
});
