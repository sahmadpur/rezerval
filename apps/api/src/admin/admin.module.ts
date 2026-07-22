import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../core/prisma.service';
import { PaymentsModule } from '../payments/payments.module';
import { AdminAuditController } from './admin-audit.controller';
import { AdminAuditService } from './admin-audit.service';
import { AdminBillingController } from './admin-billing.controller';
import { AdminBillingService } from './admin-billing.service';
import { AdminStatsController } from './admin-stats.controller';
import { AdminStatsService } from './admin-stats.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/**
 * Admin user management + impersonation (Task 1.8), manual billing powers
 * (Task 4.3: mark-paid/void invoices, extend-trial/discount subscriptions,
 * admin-created businesses), and the dashboard's platform stats +
 * audit-log viewer (Task 5.3). `AuthModule` supplies
 * `SessionGuard`/`RolesGuard`/`SessionService` (already exported from
 * there); `PaymentsModule` supplies `BillingReactivationService` (shared
 * with the AzBank webhook's own "mark paid" path); this module only adds
 * what's specific to `/admin/*`.
 */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule, PaymentsModule],
  controllers: [
    AdminUsersController,
    AdminBillingController,
    AdminStatsController,
    AdminAuditController,
  ],
  providers: [
    AdminUsersService,
    AdminBillingService,
    AdminStatsService,
    AdminAuditService,
    DenyImpersonatedGuard,
  ],
})
export class AdminModule {}
