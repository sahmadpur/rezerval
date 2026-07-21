import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { formatDdMmYyyyBaku } from './templates/invoice.html';
import { InvoicePdfService } from './invoice-pdf.service';
import { InvoicingService } from './invoicing.service';

/**
 * `InvoicingService.onInvoiceCreated` (Task 4.1) is a deliberate no-op
 * "integration point": it's called after each invoice's DB transaction
 * commits, outside that transaction, specifically so a downstream failure
 * here (PDF rendering, email delivery) can never roll back the invoice
 * itself.
 *
 * This subclass is the Task 4.2 implementation of that hook. It's wired in
 * as the concrete provider for the `InvoicingService` DI token (see
 * `billing.module.ts`) via `useClass`, rather than editing
 * `invoicing.service.ts` directly -- that keeps the 4.1 unit suite (which
 * instantiates the base class directly with a minimal provider set)
 * untouched, and keeps this task's file-ownership boundary clean.
 *
 * `InvoicingProcessor` and anything else that injects `InvoicingService`
 * gets this subclass transparently; `runDaily`'s own `this.onInvoiceCreated(id)`
 * call dispatches to the override below via normal JS prototype dispatch.
 */
@Injectable()
export class InvoicingServiceWithDelivery extends InvoicingService {
  private readonly deliveryLogger = new Logger(
    InvoicingServiceWithDelivery.name,
  );
  // `InvoicingService`'s own `prisma` field is private (not accessible from
  // here, and a same-named private field on this subclass would collide
  // with it under TS's nominal private-member typing) -- this is the same
  // injected singleton instance, kept under its own name for this
  // subclass's own queries.
  private readonly deliveryPrisma: PrismaService;

  constructor(
    prisma: PrismaService,
    @Inject(APP_CONFIG) config: EnvConfig,
    private readonly pdf: InvoicePdfService,
    private readonly mailer: MailerService,
  ) {
    super(prisma, config);
    this.deliveryPrisma = prisma;
  }

  /**
   * Renders the invoice PDF and emails the business owner. Deliberately
   * swallows every error (logs instead) -- this runs after the invoice is
   * already committed, so a PDF/SMTP hiccup must never propagate back into
   * `runDaily`'s loop and abort billing for the remaining subscriptions.
   *
   * TODO(retry): failures here currently require a manual re-render (the
   * owner-facing "download PDF" endpoint renders on demand if `pdfPath` is
   * missing, which covers the PDF half) or a manual resend; a proper retry
   * queue is out of scope for this task.
   */
  protected override async onInvoiceCreated(invoiceId: string): Promise<void> {
    try {
      await this.pdf.render(invoiceId);

      const invoice = await this.deliveryPrisma.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        include: {
          subscription: { include: { business: { include: { owner: true } } } },
        },
      });
      const owner = invoice.subscription.business.owner;

      await this.mailer.send(
        owner.email,
        'invoice_issued',
        owner.preferredLanguage,
        {
          invoiceNumber: invoice.number,
          periodStart: formatDdMmYyyyBaku(invoice.periodStart),
          periodEnd: formatDdMmYyyyBaku(invoice.periodEnd),
          plan: invoice.plan,
          amount: `${invoice.amountAzn.toFixed(2)} AZN`,
          status: invoice.status,
        },
        { invoiceId: invoice.id },
      );
    } catch (error) {
      this.deliveryLogger.error(
        `onInvoiceCreated delivery failed for invoice ${invoiceId} (PDF/email) -- invoice itself is already committed and unaffected: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
