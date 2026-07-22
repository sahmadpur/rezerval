import { promises as fs } from 'fs';
import * as path from 'path';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { HtmlToPdfService } from '../core/html-to-pdf.service';
import { PrismaService } from '../core/prisma.service';
import { trialMonthNumber } from './billing-math';
import {
  buildInvoiceHtml,
  type InvoiceHtmlData,
  type InvoiceTrialNote,
} from './templates/invoice.html';

/**
 * Renders one invoice's localized HTML (owner's `preferredLanguage`) to a
 * PDF via the shared `HtmlToPdfService` (Task 5.2 extracted the actual
 * Chromium browser lifecycle out of this class into
 * `core/html-to-pdf.service.ts` so invoice PDFs and premium reports share
 * one process-wide browser instance), saves it under
 * `<STORAGE_DIR>/invoices/<businessId>/<number>.pdf`, and persists the
 * resulting path on the `Invoice` row.
 */
@Injectable()
export class InvoicePdfService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
    private readonly htmlToPdf: HtmlToPdfService,
  ) {}

  /** Renders `invoiceId`'s PDF and returns the (repo-root-relative, by
   * default) path it was written to. Persists that path on the Invoice row. */
  async render(invoiceId: string): Promise<string> {
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: {
        subscription: {
          include: { business: { include: { owner: true } } },
        },
      },
    });

    const { subscription } = invoice;
    const { business } = subscription;
    const { owner } = business;
    const locale = owner.preferredLanguage;

    // VAT is a display-only line derived from the already-computed
    // (Decimal, billing-math-produced) invoice amount -- never floating
    // point.
    const vatAmount = new Prisma.Decimal(invoice.amountAzn)
      .mul(invoice.vatPercent)
      .div(100)
      .toDecimalPlaces(2);

    const data: InvoiceHtmlData = {
      invoiceNumber: invoice.number,
      businessLegalName: business.legalName,
      businessVoen: business.voen,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      plan: invoice.plan,
      amountAzn: invoice.amountAzn.toFixed(2),
      vatPercent: invoice.vatPercent,
      vatAmountAzn: vatAmount.toFixed(2),
      status: invoice.status,
      issuedAt: invoice.issuedAt,
      dueAt: invoice.dueAt,
      trial: this.trialNote(invoice.status, invoice.periodStart, subscription),
    };

    const html = buildInvoiceHtml(data, locale);
    const pdfBuffer = await this.htmlToPdf.renderPdfBuffer(html);

    const filePath = this.invoicePath(business.id, invoice.number);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, pdfBuffer);

    await this.prisma.invoice.update({
      where: { id: invoice.id },
      data: { pdfPath: filePath },
    });

    return filePath;
  }

  /** Trial note data for a `FREE_PERIOD` invoice, or `null` otherwise
   * (including the defensive case where the math disagrees -- an invoice
   * marked FREE_PERIOD whose period has actually reached trialEndsAt would
   * be an upstream (4.1) bug, not something this template should paper over
   * silently, but it must never throw here). */
  private trialNote(
    status: string,
    periodStart: Date,
    subscription: { trialEndsAt: Date; createdAt: Date },
  ): InvoiceTrialNote | null {
    if (status !== 'FREE_PERIOD') return null;

    const monthNumber = trialMonthNumber(
      subscription.trialEndsAt,
      periodStart,
      subscription.createdAt,
    );
    if (monthNumber === null) return null;

    return { monthNumber, firstPaymentDate: subscription.trialEndsAt };
  }

  private invoicePath(businessId: string, invoiceNumber: string): string {
    const base = this.config.STORAGE_DIR || './storage';
    return path.join(base, 'invoices', businessId, `${invoiceNumber}.pdf`);
  }
}
