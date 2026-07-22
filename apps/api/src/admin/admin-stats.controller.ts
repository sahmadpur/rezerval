import { Controller, Get, HttpCode, HttpStatus, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SessionGuard } from '../auth/guards/session.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { AdminStatsService } from './admin-stats.service';
import type { StatsQuery } from './admin-stats.schemas';
import { statsQuerySchema } from './admin-stats.schemas';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/** Same guard stack as `AdminUsersController`/`AdminBillingController` -- see their doc comments. */
const ADMIN_GUARDS = [SessionGuard, RolesGuard, DenyImpersonatedGuard] as const;

/** Platform stats behind the admin dashboard (Task 5.3). */
@Controller('admin')
@UseGuards(...ADMIN_GUARDS)
@Roles('ADMIN')
export class AdminStatsController {
  constructor(private readonly adminStats: AdminStatsService) {}

  @Get('stats')
  @HttpCode(HttpStatus.OK)
  async getStats(
    @Query(new ZodValidationPipe(statsQuerySchema)) query: StatsQuery,
  ) {
    return this.adminStats.getStats(query.month);
  }
}
