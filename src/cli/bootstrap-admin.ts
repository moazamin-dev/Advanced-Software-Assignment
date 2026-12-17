import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { AppConfig } from '../config/configuration';
import { AuthService } from '../modules/auth/auth.service';

async function run(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const configService = app.get(ConfigService);
    const admin = configService.get<AppConfig['bootstrapAdmin']>('bootstrapAdmin');
    if (!admin) {
      throw new Error(
        'INITIAL_ADMIN_MOBILE, INITIAL_ADMIN_PASSWORD, and INITIAL_ADMIN_NAME are required',
      );
    }

    const authService = app.get(AuthService);
    const result = await authService.bootstrapAdmin(admin);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await app.close();
  }
}

void run();
