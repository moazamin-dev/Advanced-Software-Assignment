import { Injectable } from '@nestjs/common';

export interface HealthResponse {
  status: 'ok';
  uptime: number;
}

@Injectable()
export class AppService {
  getHello(): string {
    return 'PayLink API is running';
  }

  getHealth(): HealthResponse {
    return { status: 'ok', uptime: process.uptime() };
  }
}
