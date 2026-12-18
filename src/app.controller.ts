import { Controller, Get, Req } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { AppService, HealthResponse } from './app.service';
import { Public } from './common/security/security';
import { ApiPaylinkEndpoint } from './common/swagger/api-paylink-endpoint';

@Public()
@ApiTags('System')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiPaylinkEndpoint({
    summary: 'Root service message',
    description: 'Simple liveness-style root response. Public endpoint (no authentication). Browser users get the PayLink UI.',
    auth: 'public',
  })
  @ApiOkResponse({ description: 'Service is running.', schema: { type: 'string', example: 'PayLink API is running' } })
  getHello(@Req() req?: any): any {
    const accept = String(req?.headers?.accept || '');
    if (accept.includes('text/html')) {
      const candidates = [
        join(__dirname, 'public', 'index.html'),
        join(process.cwd(), 'src', 'public', 'index.html'),
        join(process.cwd(), 'dist', 'src', 'public', 'index.html'),
      ];
      const p = candidates.find((c) => existsSync(c));
      if (p) return readFileSync(p, 'utf8');
    }
    return this.appService.getHello();
  }

  @Get('health')
  @ApiPaylinkEndpoint({
    summary: 'Health check',
    description: 'Returns process health status and uptime. Public endpoint (no authentication).',
    auth: 'public',
  })
  @ApiOkResponse({
    description: 'Health status.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['ok'], example: 'ok' },
        uptime: { type: 'number', example: 123.45 },
      },
      required: ['status', 'uptime'],
    },
  })
  getHealth(): HealthResponse {
    return this.appService.getHealth();
  }
}
