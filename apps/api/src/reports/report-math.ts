import { getISOWeek, getISOWeekYear } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import type { BookingStatus } from '@prisma/client';
import { Prisma } from '@prisma/client';

/**
 * Pure report-domain math: date-range resolution, KPI percentages, and
 * Decimal-safe revenue/grouping totals. No I/O, no Prisma client, no Nest
 * DI -- every input is passed in explicitly (mirrors `billing/billing-math.ts`)
 * so this stays exhaustively unit testable without a database.
 */

const TIME_ZONE = 'Asia/Baku';

/**
 * Resolves a report's `[from, to]` (both `YYYY-MM-DD`, Asia/Baku calendar
 * dates) into the UTC instant range to query bookings by: `from` 00:00:00.000
 * through `to` 23:59:59.999, both interpreted in Asia/Baku. This is an
 * *inclusive* range on both ends (a booking starting exactly at `to`
 * 23:59:59 is included; one starting at `to+1` 00:00:00 is not).
 */
export function bakuRangeUtc(
  from: string,
  to: string,
): { start: Date; end: Date } {
  return {
    start: fromZonedTime(`${from}T00:00:00.000`, TIME_ZONE),
    end: fromZonedTime(`${to}T23:59:59.999`, TIME_ZONE),
  };
}

/** `dd.MM.yyyy` in Asia/Baku -- the platform-wide date display format
 * (duplicated in spirit from `billing/templates/invoice.html.ts`'s function
 * of the same name; kept local so this module has no dependency on the
 * billing module beyond what's re-exported/reused explicitly elsewhere). */
export function formatDdMmYyyyBaku(date: Date): string {
  const zoned = toZonedTime(date, TIME_ZONE);
  const y = zoned.getFullYear();
  const m = String(zoned.getMonth() + 1).padStart(2, '0');
  const d = String(zoned.getDate()).padStart(2, '0');
  return `${d}.${m}.${y}`;
}

/** `HH:mm` in Asia/Baku. */
export function formatHHmmBaku(date: Date): string {
  const zoned = toZonedTime(date, TIME_ZONE);
  const hh = String(zoned.getHours()).padStart(2, '0');
  const mm = String(zoned.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** Rounds to 1 decimal place (the platform-wide rounding rule for report
 * percentages), e.g. `round1(33.333) === 33.3`. */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export interface KpiResult {
  /** All bookings in range, any status -- "how many appointments were
   * there", not the rate denominator below. */
  totalAppointments: number;
  /** `COMPLETED / denominator`, 1dp, as a percent (e.g. `66.7`). `0` when
   * the denominator is empty. */
  completionRatePct: number;
  /** `NO_SHOW / denominator`, 1dp, as a percent. `0` when the denominator
   * is empty. */
  noShowRatePct: number;
}

/**
 * KPI math for the PDF report's cover-page blocks. Denominator = all
 * bookings in range *except* PENDING (a PENDING booking was never actually
 * confirmed to happen, so it shouldn't dilute either rate) -- this is the
 * plan's explicit definition, stated verbatim on the rendered report next
 * to these numbers (see `templates/report.html.ts`).
 */
export function computeKpis(bookings: { status: BookingStatus }[]): KpiResult {
  const totalAppointments = bookings.length;
  const denominatorBookings = bookings.filter((b) => b.status !== 'PENDING');
  const denominator = denominatorBookings.length;

  if (denominator === 0) {
    return { totalAppointments, completionRatePct: 0, noShowRatePct: 0 };
  }

  const completed = denominatorBookings.filter(
    (b) => b.status === 'COMPLETED',
  ).length;
  const noShow = denominatorBookings.filter(
    (b) => b.status === 'NO_SHOW',
  ).length;

  return {
    totalAppointments,
    completionRatePct: round1((completed / denominator) * 100),
    noShowRatePct: round1((noShow / denominator) * 100),
  };
}

/**
 * Sum of `priceAzn` across `COMPLETED`-only bookings, as a `Prisma.Decimal`
 * -- never floating point. This is the platform-wide "revenue" definition
 * for reports (stated as a note on both the Excel summary sheet and the PDF
 * report): a PENDING/CONFIRMED booking hasn't happened yet and a
 * cancelled/no-show one never will, so neither counts as revenue.
 */
export function revenueCompletedTotal(
  bookings: { status: BookingStatus; priceAzn: Prisma.Decimal }[],
): Prisma.Decimal {
  return bookings
    .filter((b) => b.status === 'COMPLETED')
    .reduce((sum, b) => sum.add(b.priceAzn), new Prisma.Decimal(0));
}

export interface StatusTotal {
  status: BookingStatus;
  count: number;
}

/** Counts per `BookingStatus` present in `bookings`, sorted by status name
 * for deterministic output. Statuses with zero bookings are omitted. */
export function totalsByStatus(
  bookings: { status: BookingStatus }[],
): StatusTotal[] {
  const counts = new Map<BookingStatus, number>();
  for (const b of bookings) {
    counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => a.status.localeCompare(b.status));
}

export interface GroupTotal {
  key: string;
  count: number;
  /** Decimal, `COMPLETED`-only revenue for this group -- never floating
   * point (same definition as `revenueCompletedTotal`). */
  revenueCompleted: Prisma.Decimal;
}

/**
 * Groups `bookings` by `keyFn(booking)` (e.g. service name, staff name),
 * with per-group booking count and `COMPLETED`-only revenue. Sorted
 * alphabetically by key for deterministic output (spreadsheet/report row
 * order is not itself meaningful data).
 */
export function groupTotals<
  T extends { status: BookingStatus; priceAzn: Prisma.Decimal },
>(bookings: T[], keyFn: (b: T) => string): GroupTotal[] {
  const groups = new Map<string, T[]>();
  for (const b of bookings) {
    const key = keyFn(b);
    const list = groups.get(key);
    if (list) {
      list.push(b);
    } else {
      groups.set(key, [b]);
    }
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      count: group.length,
      revenueCompleted: revenueCompletedTotal(group),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

export interface ChartDatum {
  label: string;
  value: number;
}

/**
 * Buckets `bookings` by ISO week (of `startsAt`, read in Asia/Baku), one
 * point per week present in the data, sorted chronologically. Label format
 * `"{ISO week-year}-W{2-digit week}"`, e.g. `"2026-W03"`.
 */
export function groupByIsoWeek(bookings: { startsAt: Date }[]): ChartDatum[] {
  const counts = new Map<
    string,
    { year: number; week: number; count: number }
  >();
  for (const b of bookings) {
    const zoned = toZonedTime(b.startsAt, TIME_ZONE);
    const year = getISOWeekYear(zoned);
    const week = getISOWeek(zoned);
    const key = `${year}-W${String(week).padStart(2, '0')}`;
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { year, week, count: 1 });
    }
  }
  return [...counts.entries()]
    .sort(([, a], [, b]) => a.year - b.year || a.week - b.week)
    .map(([label, { count }]) => ({ label, value: count }));
}

/** Top `n` services by booking count (any status -- "how popular is this
 * service", not revenue). Ties broken alphabetically for deterministic
 * output. */
export function topServicesByCount(
  bookings: { serviceNameAz: string }[],
  n: number,
): ChartDatum[] {
  const counts = new Map<string, number>();
  for (const b of bookings) {
    counts.set(b.serviceNameAz, (counts.get(b.serviceNameAz) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(
      ([aLabel, aCount], [bLabel, bCount]) =>
        bCount - aCount || aLabel.localeCompare(bLabel),
    )
    .slice(0, n)
    .map(([label, value]) => ({ label, value }));
}
