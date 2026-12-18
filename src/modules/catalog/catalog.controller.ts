import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { CatalogService } from './catalog.service';

@ApiTags('Catalog')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('billers')
  @Public()
  @ApiPaylinkEndpoint({
    summary: 'List public biller catalog',
    description:
      'Public endpoint returning active billers, services, and input fields for client-side form rendering. No authentication required.',
    auth: 'public',
  })
  @ApiOkResponse({ description: 'Active catalog.', schema: { type: 'array', items: { type: 'object', additionalProperties: true } } })
  list() {
    return this.catalog.listActiveCatalog();
  }
}
