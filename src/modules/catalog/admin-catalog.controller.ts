import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { ApiPaylinkEndpoint } from '../../common/swagger/api-paylink-endpoint';
import { CatalogService } from './catalog.service';
import { CreateBillerDto, CreatePromotionDto, CreateServiceDto, ReplaceFieldsDto, UpdateBillerDto, UpdatePromotionDto, UpdateServiceDto } from './dto/catalog.dto';

@ApiTags('Admin Catalog')
@Controller('admin')
@Roles(Role.ADMIN)
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post('billers')
  @ApiPaylinkEndpoint({ summary: 'Create biller', description: 'Admin-only catalog management. Creates a biller (and optional services/fields).', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 409] })
  @ApiBody({ type: CreateBillerDto })
  @ApiOkResponse({ description: 'Created biller.', schema: { type: 'object', additionalProperties: true } })
  createBiller(@CurrentActor() actor: AuthenticatedActor, @Body() dto: CreateBillerDto) {
    return this.catalog.createBiller(actor, dto);
  }

  @Get('billers')
  @ApiPaylinkEndpoint({ summary: 'List billers (admin)', description: 'Admin-only. Lists all billers including inactive and their services/fields.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [401, 403] })
  @ApiOkResponse({ description: 'Billers.', schema: { type: 'array', items: { type: 'object', additionalProperties: true } } })
  listBillers() {
    return this.catalog.listBillersAdmin();
  }

  @Patch('billers/:id')
  @ApiPaylinkEndpoint({ summary: 'Update biller', description: 'Admin-only. Updates biller properties/activation state.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 404, 409] })
  @ApiParam({ name: 'id' })
  @ApiBody({ type: UpdateBillerDto })
  @ApiOkResponse({ description: 'Updated biller.', schema: { type: 'object', additionalProperties: true } })
  updateBiller(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: UpdateBillerDto) {
    return this.catalog.updateBiller(actor, id, dto);
  }

  @Post('billers/:id/services')
  @ApiPaylinkEndpoint({ summary: 'Create biller service', description: 'Admin-only. Adds a service to a biller.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 404, 409] })
  @ApiParam({ name: 'id', description: 'Biller id.' })
  @ApiBody({ type: CreateServiceDto })
  @ApiOkResponse({ description: 'Updated biller view.', schema: { type: 'object', additionalProperties: true } })
  createService(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: CreateServiceDto) {
    return this.catalog.createService(actor, id, dto);
  }

  @Patch('billers/:id/services/:serviceId')
  @ApiPaylinkEndpoint({ summary: 'Update biller service', description: 'Admin-only. Updates a biller service.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 404, 409] })
  @ApiParam({ name: 'id', description: 'Biller id.' })
  @ApiParam({ name: 'serviceId', description: 'Service id.' })
  @ApiBody({ type: UpdateServiceDto })
  @ApiOkResponse({ description: 'Updated biller view.', schema: { type: 'object', additionalProperties: true } })
  updateService(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Param('serviceId') serviceId: string, @Body() dto: UpdateServiceDto) {
    return this.catalog.updateService(actor, id, serviceId, dto);
  }

  @Put('billers/:id/services/:serviceId/fields')
  @ApiPaylinkEndpoint({ summary: 'Replace service input fields', description: 'Admin-only. Replaces the full input-field list for a service.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 404] })
  @ApiParam({ name: 'id', description: 'Biller id.' })
  @ApiParam({ name: 'serviceId', description: 'Service id.' })
  @ApiBody({ type: ReplaceFieldsDto })
  @ApiOkResponse({ description: 'Updated biller view.', schema: { type: 'object', additionalProperties: true } })
  replaceFields(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Param('serviceId') serviceId: string, @Body() dto: ReplaceFieldsDto) {
    return this.catalog.replaceFields(actor, id, serviceId, dto);
  }

  @Get('promotions')
  @ApiPaylinkEndpoint({ summary: 'List promotions', description: 'Admin-only. Lists promotions (Cairo business-date windows).', auth: { bearer: true, roles: ['ADMIN'] }, errors: [401, 403] })
  @ApiOkResponse({ description: 'Promotions.', schema: { type: 'array', items: { type: 'object', additionalProperties: true } } })
  listPromotions() {
    return this.catalog.listPromotions();
  }

  @Post('promotions')
  @ApiPaylinkEndpoint({ summary: 'Create promotion', description: 'Admin-only. Creates a promotion for a biller with Cairo-date window validation and overlap checks.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 404, 409] })
  @ApiBody({ type: CreatePromotionDto })
  @ApiOkResponse({ description: 'Created promotion.', schema: { type: 'object', additionalProperties: true } })
  createPromotion(@CurrentActor() actor: AuthenticatedActor, @Body() dto: CreatePromotionDto) {
    return this.catalog.createPromotion(actor, dto);
  }

  @Patch('promotions/:id')
  @ApiPaylinkEndpoint({ summary: 'Update promotion', description: 'Admin-only. Updates a promotion; validates date window and active overlap rules.', auth: { bearer: true, roles: ['ADMIN'] }, errors: [400, 401, 403, 404, 409] })
  @ApiParam({ name: 'id' })
  @ApiBody({ type: UpdatePromotionDto })
  @ApiOkResponse({ description: 'Updated promotion.', schema: { type: 'object', additionalProperties: true } })
  updatePromotion(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: UpdatePromotionDto) {
    return this.catalog.updatePromotion(actor, id, dto);
  }
}
