import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/security/security';
import { CatalogService } from './catalog.service';

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('billers')
  @Public()
  list() {
    return this.catalog.listActiveCatalog();
  }
}
