import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { type Browser, type Page, chromium } from 'playwright';

// Playwright doesn't export `Page.pdf`'s options type by name -- it's an
// inline parameter type in `types.d.ts` -- so it's derived here instead of
// hand-duplicated.
type PdfOptions = NonNullable<Parameters<Page['pdf']>[0]>;

/**
 * Shared Playwright/Chromium browser lifecycle for every HTML->PDF render in
 * the app (invoice PDFs -- Task 4.2 -- and premium reports -- Task 5.2).
 *
 * Extracted out of `InvoicePdfService` (which originally owned this) so a
 * single Chromium instance is reused process-wide across *all* PDF-producing
 * features rather than one per feature -- launching Chromium is expensive
 * (~100s of ms), so sharing it matters more as more render call sites are
 * added.
 *
 * Launched lazily on first use, reused for every subsequent
 * `renderPdfBuffer()` call in this process, then closed on module teardown.
 * Each render gets its own page (Chromium pages are cheap/isolated; the
 * browser itself is the reused resource).
 */
@Injectable()
export class HtmlToPdfService implements OnModuleDestroy {
  private readonly logger = new Logger(HtmlToPdfService.name);
  private browser: Browser | null = null;
  private browserLaunch: Promise<Browser> | null = null;

  async onModuleDestroy(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  /**
   * Renders `html` to a PDF buffer. `html` must already be fully
   * self-contained/escaped by the caller (each template module -- e.g.
   * `billing/templates/invoice.html.ts`, `reports/templates/report.html.ts`
   * -- is responsible for escaping any tenant-controlled free text before it
   * reaches this shared, process-wide renderer).
   */
  async renderPdfBuffer(
    html: string,
    options: Partial<Pick<PdfOptions, 'format' | 'printBackground'>> = {},
  ): Promise<Buffer> {
    const browser = await this.getBrowser();
    // Belt-and-braces alongside each template's own escaping: none of this
    // app's PDF templates ever need JS, and this Chromium instance is
    // reused process-wide across every tenant's render, so disabling script
    // execution here means even an escaping bug in a template couldn't turn
    // into cross-tenant script execution -- only markup injection (which
    // each template's `escapeHtml` already prevents at the source).
    const page = await browser.newPage({ javaScriptEnabled: false });
    try {
      await page.setContent(html, { waitUntil: 'load' });
      return await page.pdf({
        format: options.format ?? 'A4',
        printBackground: options.printBackground ?? true,
      });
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
            `Failed to launch Chromium for PDF rendering: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
          throw error;
        });
    }
    return this.browserLaunch;
  }
}
