import { Prisma } from '@prisma/client';
import {
  bakuRangeUtc,
  computeKpis,
  formatDdMmYyyyBaku,
  formatHHmmBaku,
  groupByIsoWeek,
  groupTotals,
  revenueCompletedTotal,
  round1,
  topServicesByCount,
  totalsByStatus,
} from './report-math';

describe('bakuRangeUtc', () => {
  it('resolves from 00:00:00.000 to to 23:59:59.999, both Asia/Baku (UTC+4)', () => {
    const { start, end } = bakuRangeUtc('2026-01-10', '2026-01-12');
    // Asia/Baku is UTC+4 (no DST) -> 00:00 Baku == 20:00 UTC the previous day.
    expect(start.toISOString()).toBe('2026-01-09T20:00:00.000Z');
    expect(end.toISOString()).toBe('2026-01-12T19:59:59.999Z');
  });

  it('handles a single-day range (from === to)', () => {
    const { start, end } = bakuRangeUtc('2026-03-01', '2026-03-01');
    expect(start.toISOString()).toBe('2026-02-28T20:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-01T19:59:59.999Z');
    expect(start.getTime()).toBeLessThan(end.getTime());
  });
});

describe('formatDdMmYyyyBaku / formatHHmmBaku', () => {
  it('formats a UTC instant as Baku-local dd.MM.yyyy and HH:mm', () => {
    // 2026-01-10T21:30:00Z -> Baku (UTC+4) 2026-01-11 01:30
    const d = new Date('2026-01-10T21:30:00.000Z');
    expect(formatDdMmYyyyBaku(d)).toBe('11.01.2026');
    expect(formatHHmmBaku(d)).toBe('01:30');
  });
});

describe('round1', () => {
  it('rounds to 1 decimal place', () => {
    expect(round1(33.333)).toBe(33.3);
    expect(round1(66.666)).toBe(66.7);
    expect(round1(50)).toBe(50);
    expect(round1(0)).toBe(0);
  });
});

function booking(status: string, priceAzn = '0.00') {
  return { status: status as never, priceAzn: new Prisma.Decimal(priceAzn) };
}

describe('computeKpis', () => {
  it('computes exact percentages from a worked fixture, denominator excludes PENDING', () => {
    // 10 bookings: 2 PENDING (excluded from denominator), denominator = 8
    // -> 4 COMPLETED (50.0%), 2 NO_SHOW (25.0%), rest CONFIRMED/CANCELLED.
    const bookings = [
      booking('PENDING'),
      booking('PENDING'),
      booking('COMPLETED'),
      booking('COMPLETED'),
      booking('COMPLETED'),
      booking('COMPLETED'),
      booking('NO_SHOW'),
      booking('NO_SHOW'),
      booking('CANCELLED_BY_CUSTOMER'),
      booking('CONFIRMED'),
    ];
    const kpis = computeKpis(bookings);
    expect(kpis.totalAppointments).toBe(10);
    expect(kpis.completionRatePct).toBe(50);
    expect(kpis.noShowRatePct).toBe(25);
  });

  it('produces a non-terminating decimal correctly rounded to 1dp (2 of 3 completed)', () => {
    const bookings = [
      booking('COMPLETED'),
      booking('COMPLETED'),
      booking('CANCELLED_BY_BUSINESS'),
    ];
    const kpis = computeKpis(bookings);
    expect(kpis.totalAppointments).toBe(3);
    expect(kpis.completionRatePct).toBe(66.7);
    expect(kpis.noShowRatePct).toBe(0);
  });

  it('returns 0% rates (not NaN) when every booking is PENDING (empty denominator)', () => {
    const kpis = computeKpis([booking('PENDING'), booking('PENDING')]);
    expect(kpis.totalAppointments).toBe(2);
    expect(kpis.completionRatePct).toBe(0);
    expect(kpis.noShowRatePct).toBe(0);
  });

  it('returns all zeros for an empty range', () => {
    const kpis = computeKpis([]);
    expect(kpis).toEqual({
      totalAppointments: 0,
      completionRatePct: 0,
      noShowRatePct: 0,
    });
  });
});

describe('revenueCompletedTotal', () => {
  it('sums priceAzn for COMPLETED bookings only, as an exact Decimal', () => {
    const bookings = [
      booking('COMPLETED', '30.00'),
      booking('COMPLETED', '15.50'),
      booking('CONFIRMED', '99.99'), // not counted
      booking('NO_SHOW', '20.00'), // not counted
    ];
    const total = revenueCompletedTotal(bookings);
    expect(total.toFixed(2)).toBe('45.50');
  });

  it('never drifts through repeated fractional additions (Decimal, not float)', () => {
    // 0.1 + 0.2 famously !== 0.3 in IEEE754 float; Decimal must get this exact.
    const bookings = [
      booking('COMPLETED', '0.10'),
      booking('COMPLETED', '0.20'),
    ];
    expect(revenueCompletedTotal(bookings).toFixed(2)).toBe('0.30');
  });

  it('returns exactly 0.00 when nothing is COMPLETED', () => {
    expect(
      revenueCompletedTotal([booking('PENDING', '30.00')]).toFixed(2),
    ).toBe('0.00');
  });
});

describe('totalsByStatus', () => {
  it('counts bookings per status, sorted by status name, omitting absent statuses', () => {
    const bookings = [
      booking('COMPLETED'),
      booking('COMPLETED'),
      booking('PENDING'),
    ];
    expect(totalsByStatus(bookings)).toEqual([
      { status: 'COMPLETED', count: 2 },
      { status: 'PENDING', count: 1 },
    ]);
  });
});

describe('groupTotals', () => {
  it('groups by key with count + COMPLETED-only revenue, sorted alphabetically', () => {
    const bookings = [
      { ...booking('COMPLETED', '30.00'), name: 'Haircut' },
      { ...booking('CONFIRMED', '30.00'), name: 'Haircut' },
      { ...booking('COMPLETED', '15.00'), name: 'Beard trim' },
    ];
    const totals = groupTotals(bookings, (b) => b.name);
    expect(totals.map((t) => ({ key: t.key, count: t.count }))).toEqual([
      { key: 'Beard trim', count: 1 },
      { key: 'Haircut', count: 2 },
    ]);
    expect(totals[0].revenueCompleted.toFixed(2)).toBe('15.00');
    expect(totals[1].revenueCompleted.toFixed(2)).toBe('30.00');
  });
});

describe('groupByIsoWeek', () => {
  it('buckets by ISO week (Asia/Baku), sorted chronologically', () => {
    const bookings = [
      // 2026-01-05 is a Monday -> ISO week 2 of 2026.
      { startsAt: new Date('2026-01-05T08:00:00.000Z') },
      { startsAt: new Date('2026-01-06T08:00:00.000Z') },
      // 2026-01-12 -> ISO week 3.
      { startsAt: new Date('2026-01-12T08:00:00.000Z') },
    ];
    expect(groupByIsoWeek(bookings)).toEqual([
      { label: '2026-W02', value: 2 },
      { label: '2026-W03', value: 1 },
    ]);
  });

  it('reads the ISO week from the Asia/Baku-local date, not the raw UTC instant', () => {
    // 2025-12-28T21:00:00Z is 2025-12-29 01:00 in Baku (UTC+4), a Monday
    // starting ISO week 1 of 2026 -- but still Dec 28 (a Sunday, week 52 of
    // 2025) in raw UTC. Grouping must use the Baku-local date.
    const bookings = [{ startsAt: new Date('2025-12-28T21:00:00.000Z') }];
    expect(groupByIsoWeek(bookings)).toEqual([{ label: '2026-W01', value: 1 }]);
  });
});

describe('topServicesByCount', () => {
  it('returns the top N services by count, ties broken alphabetically', () => {
    function repeat(
      serviceNameAz: string,
      times: number,
    ): { serviceNameAz: string }[] {
      return Array.from({ length: times }, () => ({ serviceNameAz }));
    }
    const bookings = [
      ...repeat('Saç kəsimi', 5),
      ...repeat('Saqqal', 3),
      ...repeat('Manikür', 3),
      ...repeat('Massaj', 1),
    ];
    const top = topServicesByCount(bookings, 3);
    expect(top).toEqual([
      { label: 'Saç kəsimi', value: 5 },
      { label: 'Manikür', value: 3 },
      { label: 'Saqqal', value: 3 },
    ]);
  });
});
