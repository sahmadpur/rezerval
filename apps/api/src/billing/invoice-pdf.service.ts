import { promises as fs } from 'fs';
import * as path from 'path';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { type Browser, chromium } from 'playwright';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { trialMonthNumber } from './billing-math';
import {
  buildInvoiceHtml,
  type InvoiceHtmlData,
  type InvoiceTrialNote,
} from './templates/invoice.html';

/**
 * Renders one invoice's localized HTML (owner's `preferredLanguage`) to a
 * PDF via a headless Chromium page, saves it under
 * `<STORAGE_DIR>/invoices/<businessId>/<number>.pdf`, and persists the
 * resulting path on the `Invoice` row.
 *
 * The Chromium instance is expensive to start (~100s of ms) -- it's
 * launched lazily on first use and reused for every subsequent `render()`
 * call in this process, then closed on module teardown. Each render gets
 * its own page (Chromium pages are cheap and isolated; the browser itself
 * is the reused resource).
 */
@Injectable()
export class InvoicePdfService implements OnModuleDestroy {
  private readonly logger = new Logger(InvoicePdfService.name);
  private browser: Browser | null = null;
  private browserLaunch: Promise<Browser> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {}

  async onModuleDestroy(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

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
    const pdfBuffer = await this.renderPdfBuffer(html);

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

  private async renderPdfBuffer(html: string): Promise<Buffer> {
    const browser = await this.getBrowser();
    // Belt-and-braces alongside `escapeHtml` in the template module: the
    // invoice template never needs JS, and this Chromium instance is
    // reused process-wide across every tenant's render, so disabling
    // script execution here means even an escaping bug in the template
    // couldn't turn into cross-tenant script execution -- only markup
    // injection (which `escapeHtml` already prevents at the source).
    const page = await browser.newPage({ javaScriptEnabled: false });
    try {
      await page.setContent(html, { waitUntil: 'load' });
      return await page.pdf({ format: 'A4', printBackground: true });
    } finally {
      await page.close();
    }
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser) return this.browser;
    if (!this.browserLaunch) {
      this.browserLaunch = chromium
        .launch()
        .then((browser) => {
          this.browser = browser;
          return browser;
        })
        .catch((error: unknown) => {
          // Let the next call retry a fresh launch instead of caching a
          // rejected promise forever.
          this.browserLaunch = null;
          this.logger.error(
            `Failed to launch Chromium for invoice PDF rendering: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          throw error;
        });
    }
    return this.browserLaunch;
  }
}
