import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../core/prisma.service';
import { PaymentsModule } from '../payments/payments.module';
import { AdminBillingController } from './admin-billing.controller';
import { AdminBillingService } from './admin-billing.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/**
 * Admin user management + impersonation (Task 1.8), plus manual billing
 * powers (Task 4.3: mark-paid/void invoices, extend-trial/discount
 * subscriptions, admin-created businesses). `AuthModule` supplies
 * `SessionGuard`/`RolesGuard`/`SessionService` (already exported from
 * there); `PaymentsModule` supplies `BillingReactivationService` (shared
 * with the AzBank webhook's own "mark paid" path); this module only adds
 * what's specific to `/admin/*`.
 */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule, PaymentsModule],
  controllers: [AdminUsersController, AdminBillingController],
  providers: [AdminUsersService, AdminBillingService, DenyImpersonatedGuard],
})
export class AdminModule {}
