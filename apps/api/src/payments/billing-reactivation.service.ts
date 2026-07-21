import { Injectable, NotFoundException } from '@nestjs/common';
import { BusinessStatus, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';

/**
 * Reverses the billing-lapse effects of an invoice being paid. Called by
 * `PaymentsService` (webhook success) and `AdminBillingService`
 * (manual mark-paid) right after an invoice flips to `PAID`.
 *
 * Task 4.3 scope only: restores a subscription stuck in `GRACE`/`LOCKED`
 * back to `ACTIVE`, and a business stuck `READ_ONLY` back to `ACTIVE`. Task
 * 4.4 (dunning/grace-period enforcement) is expected to extend this with
 * whatever additional state that flow introduces (e.g. clearing a
 * grace-period timer) -- kept deliberately minimal here so this task's
 * tests only assert the two transitions above.
 */
@Injectable()
export class BillingReactivationService {
  constructor(private readonly prisma: PrismaService) {}

  async onInvoicePaid(invoiceId: string): Promise<void> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: { subscription: { include: { business: true } } },
    });
    if (!invoice) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Invoice not found',
      });
    }

    const subscription = invoice.subscription;
    const business = subscription.business;

    if (
      subscription.status === SubscriptionStatus.GRACE ||
      subscription.status === SubscriptionStatus.LOCKED
    ) {
      await this.prisma.subscription.update({
        where: { id: subscription.id },
        data: { status: SubscriptionStatus.ACTIVE },
      });
    }

    if (business.status === BusinessStatus.READ_ONLY) {
      await this.prisma.business.update({
        where: { id: business.id },
        data: { status: BusinessStatus.ACTIVE },
      });
    }
  }
}
