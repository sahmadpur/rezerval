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
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { staffCreateSchema, staffUpdateSchema } from './staff.schemas';
import type { StaffCreateRequest, StaffUpdateRequest } from './staff.schemas';
import type { StaffDeleteResultDto, StaffDto } from './staff.service';
import { StaffService } from './staff.service';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

@Controller('staff')
@UseGuards(SessionGuard, OwnerGuard)
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body(new ZodValidationPipe(staffCreateSchema)) dto: StaffCreateRequest,
    @Req() req: Request,
  ): Promise<StaffDto> {
    return this.staff.create(
      req.business!.id,
      req.user!.id,
      dto,
      clientIp(req),
    );
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(staffUpdateSchema)) dto: StaffUpdateRequest,
    @Req() req: Request,
  ): Promise<StaffDto> {
    return this.staff.update(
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
  ): Promise<StaffDeleteResultDto> {
    return this.staff.remove(req.business!.id, req.user!.id, id, clientIp(req));
  }
}
