import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ExcelReportService } from './excel-report.service';
import { PdfReportService } from './pdf-report.service';
import type { ReportGenerateResult, ReportJobData } from './report-job.types';

/** BullMQ queue name for all report-generation jobs. */
export const REPORTS_QUEUE = 'reports';
/** Job names within {@link REPORTS_QUEUE} -- also what routes each job to
 * `ExcelReportService` vs `PdfReportService` below. */
export const EXCEL_JOB = 'excel';
export const PDF_JOB = 'pdf';

/**
 * Thin BullMQ worker: report generation itself (DB query, workbook/PDF
 * build, file write) lives in `ExcelReportService`/`PdfReportService` so
 * both stay unit-testable without a queue. Runs in a background job (not
 * inline in the request) because rendering -- especially the PDF path,
 * which launches a headless-Chromium render -- is too slow to hold an HTTP
 * request open for; `ReportsController` enqueues and returns `{ jobId }`
 * immediately, and the caller polls `GET /reports/jobs/:id`.
 */
@Injectable()
@Processor(REPORTS_QUEUE)
export class ReportsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReportsProcessor.name);

  constructor(
    private readonly excel: ExcelReportService,
    private readonly pdf: PdfReportService,
  ) {
    super();
  }

  async process(job: Job<ReportJobData>): Promise<ReportGenerateResult> {
    this.logger.log(
      `Generating ${job.name} report (job ${job.id}) for business ${job.data.businessId}, ${job.data.from}..${job.data.to}`,
    );
    if (job.name === EXCEL_JOB) {
      return this.excel.generate(job.data);
    }
    if (job.name === PDF_JOB) {
      return this.pdf.generate(job.data);
    }
    throw new Error(`Unknown report job name: ${job.name}`);
  }
}
