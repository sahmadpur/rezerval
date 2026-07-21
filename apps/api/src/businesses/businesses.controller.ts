import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { businessRegistrationSchema } from '@rezerval/shared';
import type { BusinessRegistrationRequest } from '@rezerval/shared';
import { SessionGuard } from '../auth/guards/session.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import {
  businessDirectoryQuerySchema,
  businessProfileQuerySchema,
  businessSettingsUpdateSchema,
} from './businesses.schemas';
import type {
  BusinessDirectoryQuery,
  BusinessProfileQuery,
  BusinessSettingsUpdateRequest,
} from './businesses.schemas';
import type {
  BusinessOwnerDto,
  BusinessProfileDto,
} from './businesses.service';
import { BusinessesService } from './businesses.service';
import { OwnerGuard } from './guards/owner.guard';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Post()
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body(new ZodValidationPipe(businessRegistrationSchema))
    dto: BusinessRegistrationRequest,
    @Req() req: Request,
  ): Promise<{ business: { id: string; slug: string } }> {
    // `req.user` is always set here: SessionGuard throws (401) before this
    // handler runs otherwise.
    return this.businesses.register(req.user!.id, dto, clientIp(req));
  }

  @Get('mine')
  @UseGuards(SessionGuard, OwnerGuard)
  async getMine(@Req() req: Request): Promise<BusinessOwnerDto> {
    // `req.business` is always set here: OwnerGuard throws (403) otherwise.
    return this.businesses.getOwnerDto(req.business!.id);
  }

  @Patch('mine')
  @UseGuards(SessionGuard, OwnerGuard)
  async updateMine(
    @Body(new ZodValidationPipe(businessSettingsUpdateSchema))
    dto: BusinessSettingsUpdateRequest,
    @Req() req: Request,
  ): Promise<BusinessOwnerDto> {
    return this.businesses.updateSettings(req.business!.id, dto);
  }
}

@Controller('public/businesses')
export class PublicBusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Get()
  async list(
    @Query(new ZodValidationPipe(businessDirectoryQuerySchema))
    query: BusinessDirectoryQuery,
  ) {
    return this.businesses.listPublic(query);
  }

  @Get(':slug')
  async getBySlug(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(businessProfileQuerySchema))
    query: BusinessProfileQuery,
  ): Promise<BusinessProfileDto> {
    return this.businesses.getPublicBySlug(slug, query.locale);
  }
}
