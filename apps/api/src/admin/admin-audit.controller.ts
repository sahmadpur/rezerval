import { Controller, Get, HttpCode, HttpStatus, Query, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SessionGuard } from '../auth/guards/session.guard';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import { AdminAuditService } from './admin-audit.service';
import type { ListAuditQuery } from './admin-stats.schemas';
import { listAuditQuerySchema } from './admin-stats.schemas';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/** Same guard stack as `AdminUsersController`/`AdminBillingController` -- see their doc comments. */
const ADMIN_GUARDS = [SessionGuard, RolesGuard, DenyImpersonatedGuard] as const;

/** Paginated audit-log viewer behind the admin dashboard (Task 5.3). */
@Controller('admin')
@UseGuards(...ADMIN_GUARDS)
@Roles('ADMIN')
export class AdminAuditController {
  constructor(private readonly adminAudit: AdminAuditService) {}

  @Get('audit')
  @HttpCode(HttpStatus.OK)
  async list(
    @Query(new ZodValidationPipe(listAuditQuerySchema)) query: ListAuditQuery,
  ) {
    return this.adminAudit.list(query);
  }
}
