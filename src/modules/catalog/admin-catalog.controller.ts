import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { Role } from '../../common/contracts/enums';
import type { AuthenticatedActor } from '../../common/contracts/views';
import { CurrentActor, Roles } from '../../common/security/security';
import { CatalogService } from './catalog.service';
import { CreateBillerDto, CreatePromotionDto, CreateServiceDto, ReplaceFieldsDto, UpdateBillerDto, UpdatePromotionDto, UpdateServiceDto } from './dto/catalog.dto';

@Controller('admin')
@Roles(Role.ADMIN)
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post('billers')
  createBiller(@CurrentActor() actor: AuthenticatedActor, @Body() dto: CreateBillerDto) {
    return this.catalog.createBiller(actor, dto);
  }

  @Get('billers')
  listBillers() {
    return this.catalog.listBillersAdmin();
  }

  @Patch('billers/:id')
  updateBiller(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: UpdateBillerDto) {
    return this.catalog.updateBiller(actor, id, dto);
  }

  @Post('billers/:id/services')
  createService(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: CreateServiceDto) {
    return this.catalog.createService(actor, id, dto);
  }

  @Patch('billers/:id/services/:serviceId')
  updateService(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Param('serviceId') serviceId: string, @Body() dto: UpdateServiceDto) {
    return this.catalog.updateService(actor, id, serviceId, dto);
  }

  @Put('billers/:id/services/:serviceId/fields')
  replaceFields(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Param('serviceId') serviceId: string, @Body() dto: ReplaceFieldsDto) {
    return this.catalog.replaceFields(actor, id, serviceId, dto);
  }

  @Get('promotions')
  listPromotions() {
    return this.catalog.listPromotions();
  }

  @Post('promotions')
  createPromotion(@CurrentActor() actor: AuthenticatedActor, @Body() dto: CreatePromotionDto) {
    return this.catalog.createPromotion(actor, dto);
  }

  @Patch('promotions/:id')
  updatePromotion(@CurrentActor() actor: AuthenticatedActor, @Param('id') id: string, @Body() dto: UpdatePromotionDto) {
    return this.catalog.updatePromotion(actor, id, dto);
  }
}
