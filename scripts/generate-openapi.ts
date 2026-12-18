import 'reflect-metadata';
import { writeFileSync, mkdirSync } from 'fs';
import { resolve } from 'path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { buildOpenApiDocument } from '../src/main';

async function main() {
  // Create the Nest app without listening; build the same Swagger document used by /docs.
  const app = await NestFactory.create(AppModule, { logger: false });
  try {
    const document = buildOpenApiDocument(app);
    const outPath = resolve(process.cwd(), 'docs', 'openapi.json');
    mkdirSync(resolve(process.cwd(), 'docs'), { recursive: true });
    writeFileSync(outPath, JSON.stringify(document, null, 2) + '\n', 'utf8');
    // eslint-disable-next-line no-console
    console.log(`OpenAPI spec written to ${outPath}`);
    // eslint-disable-next-line no-console
    console.log(`Paths: ${Object.keys(document.paths ?? {}).length}`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
