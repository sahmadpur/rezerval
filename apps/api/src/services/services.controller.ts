import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { SessionGuard } from '../auth/guards/session.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { serviceCreateSchema, serviceUpdateSchema } from './services.schemas';
import type {
  ServiceCreateRequest,
  ServiceUpdateRequest,
} from './services.schemas';
import type { ServiceDeleteResultDto, ServiceDto } from './services.service';
import { ServicesService } from './services.service';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

@Controller('services')
@UseGuards(SessionGuard, OwnerGuard)
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body(new ZodValidationPipe(serviceCreateSchema))
    dto: ServiceCreateRequest,
    @Req() req: Request,
  ): Promise<ServiceDto> {
    // `req.business`/`req.user` are always set here: OwnerGuard/SessionGuard
    // throw (403/401) before this handler runs otherwise.
    return this.services.create(
      req.business!.id,
      req.user!.id,
      dto,
      clientIp(req),
    );
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(serviceUpdateSchema))
    dto: ServiceUpdateRequest,
    @Req() req: Request,
  ): Promise<ServiceDto> {
    return this.services.update(
      req.business!.id,
      req.user!.id,
      id,
      dto,
      clientIp(req),
    );
  }

  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<ServiceDeleteResultDto> {
    return this.services.remove(
      req.business!.id,
      req.user!.id,
      id,
      clientIp(req),
    );
  }
}
