import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Locale } from '@prisma/client';
import { BusinessStatus, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';

/**
 * Reverses the billing-lapse effects of an invoice being paid. Called by
 * `PaymentsService` (webhook success) and `AdminBillingService`
 * (manual mark-paid) right after an invoice flips to `PAID`.
 *
 * Task 4.3 laid down the two state transitions: a subscription stuck in
 * `GRACE`/`LOCKED` back to `ACTIVE`, and a business stuck `READ_ONLY` back
 * to `ACTIVE`. Task 4.4 (dunning) extends this with the `account_reactivated`
 * email -- deduped per invoice via the `Notification` log, same pattern
 * `DunningService` uses for its own emails.
 *
 * Deliberately minimal beyond that: only *this* invoice's own subscription
 * is reactivated. If the same subscription has other UNPAID invoices
 * outstanding (e.g. two missed months), they are untouched here and keep
 * running their own independent dunning clocks in `DunningService` --
 * paying one overdue invoice does not retroactively settle another. (A
 * subscription can only be LOCKED by one invoice reaching day 7 at a time
 * in practice, since `DunningService.runDaily` only ever re-LOCKs a
 * subscription that's still TRIAL/ACTIVE-turned-GRACE; the general case of
 * "which invoice actually caused today's LOCKED state" isn't tracked, so
 * paying *any* of them is what un-LOCKs -- that's the existing Task 4.3
 * behavior, unchanged here.)
 */
@Injectable()
export class BillingReactivationService {
  private readonly logger = new Logger(BillingReactivationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
  ) {}

  async onInvoicePaid(invoiceId: string): Promise<void> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id: invoiceId },
      include: {
        subscription: { include: { business: { include: { owner: true } } } },
      },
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

    await this.sendReactivatedEmailOnce(invoice.id, invoice.number, {
      email: business.owner.email,
      preferredLanguage: business.owner.preferredLanguage,
    });
  }

  /**
   * Dedupe-then-send, mirroring `DunningService`'s own `sendOnce` -- not
   * shared code (different module boundary), same pattern. `onInvoicePaid`
   * itself is already idempotent for the state transitions (a second call
   * for an already-ACTIVE/already-ACTIVE pair is a same-value no-op write),
   * so this only guards the email from going out twice, e.g. if a webhook
   * redelivers after a mark-paid already ran reactivation.
   */
  private async sendReactivatedEmailOnce(
    invoiceId: string,
    invoiceNumber: string,
    owner: { email: string; preferredLanguage: Locale },
  ): Promise<void> {
    const existing = await this.prisma.notification.findFirst({
      where: { type: 'account_reactivated', relatedInvoiceId: invoiceId },
    });
    if (existing) return;

    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });

    try {
      await this.mailer.send(
        owner.email,
        'account_reactivated',
        owner.preferredLanguage,
        {
          invoiceNumber,
          amount: `${invoice.amountAzn.toFixed(2)} AZN`,
        },
        { invoiceId },
      );
    } catch (error) {
      // Reactivation's state transitions are already committed above; a
      // mail hiccup here must never look like reactivation itself failed.
      this.logger.error(
        `account_reactivated email failed for invoice ${invoiceId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
