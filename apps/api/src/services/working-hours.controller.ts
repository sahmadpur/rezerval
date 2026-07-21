import { Body, Controller, Put, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { SessionGuard } from '../auth/guards/session.guard';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { workingHoursReplaceSchema } from './working-hours.schemas';
import type { WorkingHoursReplaceRequest } from './working-hours.schemas';
import type { WorkingHoursDto } from './working-hours.service';
import { WorkingHoursService } from './working-hours.service';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

@Controller('working-hours')
@UseGuards(SessionGuard, OwnerGuard)
export class WorkingHoursController {
  constructor(private readonly workingHours: WorkingHoursService) {}

  @Put()
  async replace(
    @Body(new ZodValidationPipe(workingHoursReplaceSchema))
    dto: WorkingHoursReplaceRequest,
    @Req() req: Request,
  ): Promise<WorkingHoursDto[]> {
    return this.workingHours.replace(
      req.business!.id,
      req.user!.id,
      dto,
      clientIp(req),
    );
  }
}
