import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { AuthModule } from '../auth/auth.module';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { HtmlToPdfModule } from '../core/html-to-pdf.module';
import { PrismaModule } from '../core/prisma.service';
import { ExcelReportService } from './excel-report.service';
import { PdfReportService } from './pdf-report.service';
import { PremiumGuard } from './plan.guard';
import { REPORTS_QUEUE, ReportsProcessor } from './reports.processor';
import { ReportsController } from './reports.controller';

/**
 * Premium reporting (Task 5.1 Excel export + Task 5.2 branded PDF report):
 * `POST /reports/excel` and `POST /reports/pdf` enqueue a background job on
 * the `reports` BullMQ queue; `ReportsProcessor` generates the file via
 * `ExcelReportService`/`PdfReportService` and the owner polls/downloads it
 * through `ReportsController`. See that controller's header comment for the
 * guard stack and download-authorization design.
 *
 * `OwnerGuard` is re-provided here directly rather than importing
 * `BusinessesModule` -- same convention as `bookings`/`staff`/`services`
 * modules (`BusinessesModule` doesn't export it; it only depends on
 * `PrismaModule`, already imported below, so re-providing is cheap).
 */
@Module({
  imports: [
    PrismaModule,
    AuthModule,
    HtmlToPdfModule,
    BullModule.registerQueue({ name: REPORTS_QUEUE }),
  ],
  controllers: [ReportsController],
  providers: [
    OwnerGuard,
    PremiumGuard,
    ExcelReportService,
    PdfReportService,
    ReportsProcessor,
  ],
})
export class ReportsModule {}
