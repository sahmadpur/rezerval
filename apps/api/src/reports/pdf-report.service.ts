import { promises as fs } from 'fs';
import * as path from 'path';
import { Inject, Injectable } from '@nestjs/common';
import type { Booking, Service, StaffMember, User } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { HtmlToPdfService } from '../core/html-to-pdf.service';
import { PrismaService } from '../core/prisma.service';
import { encodeFileId, reportFilename } from './file-id';
import type { ReportGenerateResult, ReportJobData } from './report-job.types';
import {
  bakuRangeUtc,
  computeKpis,
  groupByIsoWeek,
  revenueCompletedTotal,
  topServicesByCount,
} from './report-math';
import { buildReportHtml, type ReportTableRow } from './templates/report.html';
import { barChartSvg, hbarChartSvg } from './templates/svg-charts';

type BookingRow = Booking & {
  service: Service;
  staffMember: StaffMember | null;
  customer: User | null;
};

const TOP_SERVICES_COUNT = 5;

/** Extension -> MIME type for embedding a business logo as a `data:` URI on
 * the report cover page. Falls back to `image/png` for anything
 * unrecognized (the upload path -- outside this task -- is expected to only
 * ever produce these three). */
function logoMimeType(logoPath: string): string {
  const ext = path.extname(logoPath).slice(1).toLowerCase();
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  return 'image/png';
}

/**
 * Renders the premium branded PDF report (Task 5.2): cover (logo or
 * business name + period), KPI blocks, inline SVG charts, and the
 * appointment table -- localized to the owner's `preferredLanguage`
 * (`data.locale`, captured by the controller at enqueue time -- see
 * `report-job.types.ts`). Rendering itself goes through the shared
 * `HtmlToPdfService` (Task 5.2 extracted this out of `InvoicePdfService` so
 * invoice PDFs and reports share one process-wide Chromium instance).
 */
@Injectable()
export class PdfReportService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
    private readonly htmlToPdf: HtmlToPdfService,
  ) {}

  async generate(data: ReportJobData): Promise<ReportGenerateResult> {
    const business = await this.prisma.business.findUniqueOrThrow({
      where: { id: data.businessId },
    });
    const { start, end } = bakuRangeUtc(data.from, data.to);
    const bookings: BookingRow[] = await this.prisma.booking.findMany({
      where: {
        businessId: data.businessId,
        startsAt: { gte: start, lte: end },
      },
      include: { service: true, staffMember: true, customer: true },
      orderBy: { startsAt: 'asc' },
    });

    const kpis = computeKpis(bookings);
    // Decimal all the way through `revenueCompletedTotal`; `.toFixed(2)`
    // only at this final, single display value -- never a float
    // round-trip, and never summed again after.
    const revenueCompletedAzn = revenueCompletedTotal(bookings).toFixed(2);
    const weekChartSvg = barChartSvg(groupByIsoWeek(bookings));
    const topServicesChartSvg = hbarChartSvg(
      topServicesByCount(
        bookings.map((b) => ({ serviceNameAz: b.service.nameAz })),
        TOP_SERVICES_COUNT,
      ),
    );

    const rows: ReportTableRow[] = bookings.map((b) => ({
      startsAt: b.startsAt,
      serviceNameAz: b.service.nameAz,
      staffName: b.staffMember?.name ?? '',
      customerName: b.customer?.fullName ?? b.walkInName ?? '',
      phone: b.customer?.phone ?? b.walkInPhone ?? '',
      status: b.status,
      priceAzn: b.priceAzn.toFixed(2),
    }));

    const logoDataUri = await this.tryLoadLogo(business.logoPath);

    const html = buildReportHtml(
      {
        businessName: business.publicName,
        logoDataUri,
        periodStart: start,
        periodEnd: end,
        kpis,
        revenueCompletedAzn,
        weekChartSvg,
        topServicesChartSvg,
        rows,
      },
      data.locale,
    );

    const pdfBuffer = await this.htmlToPdf.renderPdfBuffer(html);

    const filename = reportFilename('pdf', data.from, data.to);
    const filePath = this.reportPath(data.businessId, filename);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, pdfBuffer);

    return { fileId: encodeFileId(data.businessId, filename), filePath };
  }

  private reportPath(businessId: string, filename: string): string {
    const base = this.config.STORAGE_DIR || './storage';
    return path.join(base, 'reports', businessId, filename);
  }

  /** Reads the business logo off disk and returns it as a `data:` URI, or
   * `null` (cover page falls back to the business name as text) when
   * there's no `logoPath` or the file can't be read -- a missing/unreadable
   * logo must never fail report generation. */
  private async tryLoadLogo(logoPath: string | null): Promise<string | null> {
    if (!logoPath) return null;
    try {
      const buffer = await fs.readFile(logoPath);
      return `data:${logoMimeType(logoPath)};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }
}
