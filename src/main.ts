import 'reflect-metadata';
import { ValidationError as ClassValidatorError, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationError } from './common/errors/errors';
import { SerializationInterceptor } from './common/http/serialization.interceptor';

function flattenValidationErrors(
  errors: ClassValidatorError[],
  parentPath = '',
): { field: string; message: string }[] {
  const details: { field: string; message: string }[] = [];
  for (const error of errors) {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    if (error.constraints) {
      for (const message of Object.values(error.constraints)) {
        details.push({ field, message });
      }
    }
    if (error.children && error.children.length > 0) {
      details.push(...flattenValidationErrors(error.children, field));
    }
  }
  return details;
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) => new ValidationError('Validation failed', flattenValidationErrors(errors)),
    }),
  );
  app.useGlobalInterceptors(new SerializationInterceptor());

  const configService = app.get(ConfigService);
  const port = configService.get<number>('port') ?? 3000;
  await app.listen(port, '0.0.0.0');
}

void bootstrap();
