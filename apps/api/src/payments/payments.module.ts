import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../core/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { BillingReactivationService } from './billing-reactivation.service';
import { placeholderAzBankProviderRegistration } from './providers/placeholder-azbank.provider';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

/**
 * Owns payment-provider orchestration (Task 4.3): the `PaymentProvider` DI
 * slot (bound to `PlaceholderAzBankProvider`, the only implementation
 * today), `PaymentsService`/`PaymentsController` (`/billing/invoices/:id/pay`
 * + the public `/payments/callback/azbank` webhook), and
 * `BillingReactivationService` -- exported so `AdminModule` can reuse it for
 * `POST /admin/invoices/:id/mark-paid`. `NotificationsModule` (Task 4.4)
 * is imported for `BillingReactivationService`'s `account_reactivated` email.
 */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule, NotificationsModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    BillingReactivationService,
    placeholderAzBankProviderRegistration,
  ],
  exports: [BillingReactivationService],
})
export class PaymentsModule {}
