import type { Locale } from '@prisma/client';

/**
 * Payload for both `reports` queue job kinds (`excel`, `pdf` -- see
 * `reports.processor.ts`). `locale` is the owning business's owner's
 * `preferredLanguage`, captured by `ReportsController` at enqueue time
 * (rather than looked up again in the processor) -- cheap, avoids a second
 * DB round trip in the worker, and is exactly what the PDF template needs
 * to localize (the Excel export doesn't localize column headers -- see
 * `excel-report.service.ts`'s header comment).
 */
export interface ReportJobData {
  businessId: string;
  /** `YYYY-MM-DD`, Asia/Baku calendar date, inclusive. */
  from: string;
  /** `YYYY-MM-DD`, Asia/Baku calendar date, inclusive. */
  to: string;
  locale: Locale;
}

export interface ReportGenerateResult {
  /** Opaque id for `GET /reports/download/:fileId` -- see `file-id.ts`. */
  fileId: string;
  /** Absolute/relative-to-cwd path the file was written to (for tests and
   * logging; never exposed directly to clients). */
  filePath: string;
}
