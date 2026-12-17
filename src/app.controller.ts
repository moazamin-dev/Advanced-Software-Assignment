import { Controller, Get } from '@nestjs/common';
import { AppService, HealthResponse } from './app.service';
import { Public } from './common/security/security';

@Public()
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  getHealth(): HealthResponse {
    return this.appService.getHealth();
  }
}
