import { Module } from '@nestjs/common';
import { HtmlToPdfService } from './html-to-pdf.service';

/**
 * Exposes the shared `HtmlToPdfService` (one Chromium instance, reused
 * process-wide) to any feature module that renders HTML to PDF --
 * currently `BillingModule` (invoices, Task 4.2) and `ReportsModule`
 * (branded reports, Task 5.2). Both import this module so Nest binds them
 * to the *same* provider instance rather than each standing up its own
 * browser.
 */
@Module({
  providers: [HtmlToPdfService],
  exports: [HtmlToPdfService],
})
export class HtmlToPdfModule {}
