import { BookingStatus, Locale } from '@prisma/client';
import { BRAND_DOMAIN, BRAND_NAME } from '@rezerval/shared';
import { escapeHtml } from '../../billing/templates/invoice.html';
import {
  formatDdMmYyyyBaku,
  formatHHmmBaku,
  type KpiResult,
} from '../report-math';

/** One row of the appointments table -- same columns/order as the Excel
 * "Appointments" sheet (Task 5.1) for consistency between the two exports. */
export interface ReportTableRow {
  startsAt: Date;
  serviceNameAz: string;
  /** `''` when no staff member is assigned. */
  staffName: string;
  /** Customer's full name, or the walk-in name, or `''`. */
  customerName: string;
  /** `''` when neither a customer nor a walk-in phone is on file. */
  phone: string;
  status: BookingStatus;
  /** Already formatted 2dp, e.g. `"30.00"` (no currency suffix). */
  priceAzn: string;
}

/**
 * Everything `buildReportHtml` needs to render one PDF report, already
 * resolved from the DB (no Prisma types leak in here beyond the enums, and
 * chart SVGs/aggregate math are pre-computed by the caller) -- kept a pure
 * function of plain data so it's testable without a database or Playwright,
 * same pattern as `billing/templates/invoice.html.ts`'s `buildInvoiceHtml`.
 */
export interface ReportHtmlData {
  businessName: string;
  /** `data:` URI of the business logo, or `null` to fall back to the
   * business name as cover-page text. */
  logoDataUri: string | null;
  periodStart: Date;
  periodEnd: Date;
  kpis: KpiResult;
  /** Already formatted 2dp, e.g. `"1234.50"` (no currency suffix). */
  revenueCompletedAzn: string;
  /** Pre-built `<svg>...</svg>` string -- appointments per ISO week. */
  weekChartSvg: string;
  /** Pre-built `<svg>...</svg>` string -- top 5 services by count. */
  topServicesChartSvg: string;
  rows: ReportTableRow[];
}

const LABELS: Record<Locale, Record<string, string>> = {
  [Locale.az]: {
    title: 'Hesabat',
    period: 'Dövr',
    totalAppointments: 'Ümumi görüşlər',
    completionRate: 'Tamamlanma faizi',
    noShowRate: 'Gəlməmə faizi',
    revenue: 'Gəlir (yalnız tamamlanmış)',
    appointmentsPerWeek: 'Həftələr üzrə görüşlər',
    topServices: 'Ən çox seçilən xidmətlər (top 5)',
    appointments: 'Görüşlər',
    date: 'Tarix',
    time: 'Saat',
    service: 'Xidmət',
    staff: 'İşçi',
    customer: 'Müştəri',
    phone: 'Telefon',
    status: 'Status',
    price: 'Qiymət',
    definitions:
      'Tamamlanma və gəlməmə faizləri PENDING statuslu görüşlər çıxılmaqla hesablanır (məxrəc = bu dövrdəki bütün görüşlər - PENDING). Gəlir yalnız COMPLETED statuslu görüşlərin məbləğlərinin cəmidir.',
  },
  [Locale.ru]: {
    title: 'Отчёт',
    period: 'Период',
    totalAppointments: 'Всего записей',
    completionRate: 'Процент завершения',
    noShowRate: 'Процент неявок',
    revenue: 'Доход (только завершённые)',
    appointmentsPerWeek: 'Записи по неделям',
    topServices: 'Популярные услуги (топ 5)',
    appointments: 'Записи',
    date: 'Дата',
    time: 'Время',
    service: 'Услуга',
    staff: 'Специалист',
    customer: 'Клиент',
    phone: 'Телефон',
    status: 'Статус',
    price: 'Цена',
    definitions:
      'Процент завершения и процент неявок рассчитываются без учёта записей со статусом PENDING (знаменатель = все записи периода minus PENDING). Доход -- сумма только по записям со статусом COMPLETED.',
  },
  [Locale.en]: {
    title: 'Report',
    period: 'Period',
    totalAppointments: 'Total appointments',
    completionRate: 'Completion rate',
    noShowRate: 'No-show rate',
    revenue: 'Revenue (completed only)',
    appointmentsPerWeek: 'Appointments per week',
    topServices: 'Top services (top 5)',
    appointments: 'Appointments',
    date: 'Date',
    time: 'Time',
    service: 'Service',
    staff: 'Staff',
    customer: 'Customer',
    phone: 'Phone',
    status: 'Status',
    price: 'Price',
    definitions:
      'Completion rate and no-show rate exclude PENDING bookings from the denominator (denominator = all bookings in the period minus PENDING). Revenue is the sum of COMPLETED bookings only.',
  },
};

const STATUS_LABELS: Record<Locale, Record<BookingStatus, string>> = {
  [Locale.az]: {
    PENDING: 'Gözləyir',
    CONFIRMED: 'Təsdiqlənib',
    COMPLETED: 'Tamamlanıb',
    CANCELLED_BY_CUSTOMER: 'Müştəri ləğv edib',
    CANCELLED_BY_BUSINESS: 'Biznes ləğv edib',
    NO_SHOW: 'Gəlməyib',
  },
  [Locale.ru]: {
    PENDING: 'Ожидает',
    CONFIRMED: 'Подтверждено',
    COMPLETED: 'Завершено',
    CANCELLED_BY_CUSTOMER: 'Отменено клиентом',
    CANCELLED_BY_BUSINESS: 'Отменено бизнесом',
    NO_SHOW: 'Неявка',
  },
  [Locale.en]: {
    PENDING: 'Pending',
    CONFIRMED: 'Confirmed',
    COMPLETED: 'Completed',
    CANCELLED_BY_CUSTOMER: 'Cancelled by customer',
    CANCELLED_BY_BUSINESS: 'Cancelled by business',
    NO_SHOW: 'No-show',
  },
};

function tableRowsHtml(rows: ReportTableRow[], locale: Locale): string {
  const statusLabels = STATUS_LABELS[locale];
  return rows
    .map(
      (r) => `<tr>
        <td>${formatDdMmYyyyBaku(r.startsAt)}</td>
        <td>${formatHHmmBaku(r.startsAt)}</td>
        <td>${escapeHtml(r.serviceNameAz)}</td>
        <td>${escapeHtml(r.staffName)}</td>
        <td>${escapeHtml(r.customerName)}</td>
        <td>${escapeHtml(r.phone)}</td>
        <td>${statusLabels[r.status]}</td>
        <td>${r.priceAzn} AZN</td>
      </tr>`,
    )
    .join('');
}

/**
 * Pure HTML-generation function: no I/O, no Playwright. `PdfReportService`
 * feeds this HTML string to the shared `HtmlToPdfService` to produce the
 * PDF; kept separate so template content (localization, KPI definitions,
 * chart embedding) is unit-testable without launching a browser or hitting
 * the database.
 */
export function buildReportHtml(data: ReportHtmlData, locale: Locale): string {
  const l = LABELS[locale];
  const periodText = `${formatDdMmYyyyBaku(data.periodStart)} – ${formatDdMmYyyyBaku(data.periodEnd)}`;

  const coverBrand = data.logoDataUri
    ? `<img class="logo" src="${data.logoDataUri}" alt="${escapeHtml(data.businessName)}" />`
    : `<h1 class="business-name">${escapeHtml(data.businessName)}</h1>`;

  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8" />
    <title>${l.title} — ${escapeHtml(data.businessName)}</title>
    <style>
      body { font-family: Arial, Helvetica, sans-serif; color: #18181b; padding: 32px; }
      .cover { text-align: center; padding: 48px 0; border-bottom: 2px solid #e4e4e7; margin-bottom: 24px; }
      .cover .logo { max-height: 96px; max-width: 320px; }
      .cover .business-name { font-size: 28px; margin: 0; }
      .cover .brand { color: #71717a; font-size: 12px; margin-top: 8px; }
      .cover .period { font-size: 16px; margin-top: 16px; color: #3f3f46; }
      .kpis { display: flex; gap: 16px; margin-bottom: 24px; }
      .kpi { flex: 1; background: #f4f4f5; border-radius: 8px; padding: 12px 16px; }
      .kpi .value { font-size: 22px; font-weight: bold; }
      .kpi .label { font-size: 11px; color: #52525b; }
      .definitions { font-size: 10px; color: #71717a; margin-bottom: 24px; }
      h2 { font-size: 15px; margin: 24px 0 8px; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { padding: 5px 6px; font-size: 11px; border-bottom: 1px solid #e4e4e7; text-align: left; }
      th { color: #52525b; font-weight: 600; }
      .charts { margin: 16px 0; }
    </style>
  </head>
  <body>
    <div class="cover">
      ${coverBrand}
      <div class="brand">${BRAND_NAME} · ${BRAND_DOMAIN}</div>
      <div class="period">${l.period}: ${periodText}</div>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="value">${data.kpis.totalAppointments}</div><div class="label">${l.totalAppointments}</div></div>
      <div class="kpi"><div class="value">${data.kpis.completionRatePct}%</div><div class="label">${l.completionRate}</div></div>
      <div class="kpi"><div class="value">${data.kpis.noShowRatePct}%</div><div class="label">${l.noShowRate}</div></div>
      <div class="kpi"><div class="value">${data.revenueCompletedAzn} AZN</div><div class="label">${l.revenue}</div></div>
    </div>
    <p class="definitions">${l.definitions}</p>

    <h2>${l.appointmentsPerWeek}</h2>
    <div class="charts">${data.weekChartSvg}</div>

    <h2>${l.topServices}</h2>
    <div class="charts">${data.topServicesChartSvg}</div>

    <h2>${l.appointments}</h2>
    <table>
      <thead>
        <tr>
          <th>${l.date}</th>
          <th>${l.time}</th>
          <th>${l.service}</th>
          <th>${l.staff}</th>
          <th>${l.customer}</th>
          <th>${l.phone}</th>
          <th>${l.status}</th>
          <th>${l.price}</th>
        </tr>
      </thead>
      <tbody>
        ${tableRowsHtml(data.rows, locale)}
      </tbody>
    </table>
  </body>
</html>`;
}
