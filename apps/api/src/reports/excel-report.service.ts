import { promises as fs } from 'fs';
import * as path from 'path';
import { Inject, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Booking, Service, StaffMember, User } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { encodeFileId, reportFilename } from './file-id';
import {
  formatDdMmYyyyBaku,
  formatHHmmBaku,
  groupTotals,
  bakuRangeUtc,
  revenueCompletedTotal,
  totalsByStatus,
} from './report-math';
import type { ReportGenerateResult, ReportJobData } from './report-job.types';

type BookingRow = Booking & {
  service: Service;
  staffMember: StaffMember | null;
  customer: User | null;
};

const UNASSIGNED_STAFF_LABEL = 'Unassigned';

function customerName(b: BookingRow): string {
  return b.customer?.fullName ?? b.walkInName ?? '';
}

function customerPhone(b: BookingRow): string {
  return b.customer?.phone ?? b.walkInPhone ?? '';
}

/**
 * Renders the premium "Appointments" + "Summary" Excel export (Task 5.1)
 * via ExcelJS. Headers are English-only/unlocalized (unlike the PDF report,
 * Task 5.2, which localizes to the owner's `preferredLanguage`) --
 * spreadsheet software and the raw enum-shaped status/plan strings this
 * sheet exposes are inherently a power-user/back-office surface, and the
 * task brief only calls out localization for the PDF.
 */
@Injectable()
export class ExcelReportService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {}

  async generate(data: ReportJobData): Promise<ReportGenerateResult> {
    const { start, end } = bakuRangeUtc(data.from, data.to);
    const bookings: BookingRow[] = await this.prisma.booking.findMany({
      where: {
        businessId: data.businessId,
        startsAt: { gte: start, lte: end },
      },
      include: { service: true, staffMember: true, customer: true },
      orderBy: { startsAt: 'asc' },
    });

    const workbook = new ExcelJS.Workbook();
    this.buildAppointmentsSheet(workbook, bookings);
    this.buildSummarySheet(workbook, bookings);

    const filename = reportFilename('excel', data.from, data.to);
    const filePath = this.reportPath(data.businessId, filename);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await workbook.xlsx.writeFile(filePath);

    return { fileId: encodeFileId(data.businessId, filename), filePath };
  }

  private reportPath(businessId: string, filename: string): string {
    const base = this.config.STORAGE_DIR || './storage';
    return path.join(base, 'reports', businessId, filename);
  }

  private buildAppointmentsSheet(
    workbook: ExcelJS.Workbook,
    bookings: BookingRow[],
  ): void {
    const sheet = workbook.addWorksheet('Appointments');
    sheet.columns = [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Time', key: 'time', width: 8 },
      { header: 'Service', key: 'service', width: 26 },
      { header: 'Staff', key: 'staff', width: 20 },
      { header: 'Customer', key: 'customer', width: 24 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Status', key: 'status', width: 22 },
      { header: 'Price (AZN)', key: 'price', width: 12 },
    ];

    for (const b of bookings) {
      sheet.addRow({
        date: formatDdMmYyyyBaku(b.startsAt),
        time: formatHHmmBaku(b.startsAt),
        service: b.service.nameAz,
        staff: b.staffMember?.name ?? '',
        customer: customerName(b),
        phone: customerPhone(b),
        status: b.status,
        // Display-only Decimal->number conversion, same precedent as
        // `billing/invoices.controller.ts`'s `toInvoiceDto` -- no further
        // math is ever performed on this cell value.
        price: Number(b.priceAzn),
      });
    }
  }

  private buildSummarySheet(
    workbook: ExcelJS.Workbook,
    bookings: BookingRow[],
  ): void {
    const sheet = workbook.addWorksheet('Summary');
    sheet.getColumn(1).width = 28;
    sheet.getColumn(2).width = 10;
    sheet.getColumn(3).width = 22;

    sheet.addRow(['By status']);
    sheet.addRow(['Status', 'Count']);
    for (const t of totalsByStatus(bookings)) {
      sheet.addRow([t.status, t.count]);
    }
    sheet.addRow([]);

    sheet.addRow(['By service']);
    sheet.addRow(['Service', 'Count', 'Revenue (COMPLETED only, AZN)']);
    for (const t of groupTotals(bookings, (b) => b.service.nameAz)) {
      sheet.addRow([t.key, t.count, t.revenueCompleted.toNumber()]);
    }
    sheet.addRow([]);

    sheet.addRow(['By staff']);
    sheet.addRow(['Staff', 'Count', 'Revenue (COMPLETED only, AZN)']);
    for (const t of groupTotals(
      bookings,
      (b) => b.staffMember?.name ?? UNASSIGNED_STAFF_LABEL,
    )) {
      sheet.addRow([t.key, t.count, t.revenueCompleted.toNumber()]);
    }
    sheet.addRow([]);

    // Decimal all the way through `revenueCompletedTotal`; `.toNumber()`
    // only at this final, single display cell -- never before, and never
    // summed again after (no float re-accumulation of money).
    const totalRevenue = revenueCompletedTotal(bookings);
    sheet.addRow([
      'Total revenue (COMPLETED only, AZN)',
      totalRevenue.toNumber(),
    ]);
    sheet.addRow([
      'Note: revenue = sum of priceAzn for bookings with status COMPLETED only ' +
        '(PENDING/CONFIRMED/CANCELLED*/NO_SHOW bookings are excluded).',
    ]);
  }
}
