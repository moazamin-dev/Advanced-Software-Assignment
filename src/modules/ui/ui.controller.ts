import { Controller, Get, Header } from '@nestjs/common';
import { join } from 'path';
import { existsSync, readFileSync } from 'fs';
import { Public } from '../../common/security/security';

function readUi(file: string): string {
  const candidates = [
    join(__dirname, '..', '..', 'public', file),
    join(process.cwd(), 'src', 'public', file),
    join(process.cwd(), 'dist', 'src', 'public', file),
  ];
  const p = candidates.find((c) => existsSync(c));
  return p ? readFileSync(p, 'utf8') : '';
}

@Public()
@Controller()
export class UiController {
  @Get('app')
  @Header('Content-Type', 'text/html; charset=utf-8')
  app(): string {
    return readUi('index.html');
  }

  @Get('app.css')
  @Header('Content-Type', 'text/css; charset=utf-8')
  css(): string {
    return readUi('app.css');
  }

  @Get('app.js')
  @Header('Content-Type', 'application/javascript; charset=utf-8')
  js(): string {
    return readUi('app.js');
  }
}
