import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { CLOCK, type Clock } from '../businesses/clock';
import { PrismaService } from '../core/prisma.service';
import { computeSlots, type Slot, type WorkingHoursRow } from './slot-engine';

/** Either the root client or an interactive-transaction client -- every
 * query this service issues is a plain model delegate call available on
 * both, so callers (`BookingsService`) can pass a `tx` to make the
 * recompute part of an atomic create/reschedule. */
type Db = PrismaService | Prisma.TransactionClient;

export interface StaffCandidate {
  staffId: string | null;
  hours: WorkingHoursRow[];
}

export interface ComputeSlotsParams {
  businessId: string;
  serviceId: string;
  service: { durationMin: number; bufferMin: number };
  date: string; // "yyyy-MM-dd", Asia/Baku calendar date
  staffId?: string;
  now: Date;
}

export interface ComputeAvailabilitySummaryParams {
  businessId: string;
  serviceId: string;
  service: { durationMin: number; bufferMin: number };
  from: string; // "yyyy-MM-dd", inclusive
  to: string; // "yyyy-MM-dd", inclusive
  staffId?: string;
  now: Date;
}

export interface AvailabilityDaySummary {
  date: string; // "yyyy-MM-dd"
  hasSlots: boolean;
}

/**
 * Loads the data `scheduling/slot-engine.ts`'s pure `computeSlots` needs
 * (working hours, incl. per-staff overrides, and same-day PENDING/CONFIRMED
 * bookings) and calls it. Used both by the public slots endpoint and by
 * `BookingsService` to revalidate a requested slot inside a booking-creation
 * transaction (hence every method takes an optional `db` client, defaulting
 * to the root `PrismaService`, so it can run against a `tx` instead).
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Active staff (of `businessId`) with a `StaffService` link to `serviceId`. */
  private async staffPerformingService(
    db: Db,
    businessId: string,
    serviceId: string,
  ): Promise<string[]> {
    const rows = await db.staffService.findMany({
      where: { serviceId, staff: { businessId, isActive: true } },
      select: { staffId: true },
    });
    return rows.map((row) => row.staffId);
  }

  /**
   * Effective working-hours rows for `staffId` (or the business-level rows
   * when `staffId` is `null`): a staff member's own override rows win when
   * present at all, else business-level (`staffId: null`) rows apply.
   */
  private async hoursFor(
    db: Db,
    businessId: string,
    staffId: string | null,
  ): Promise<WorkingHoursRow[]> {
    if (staffId !== null) {
      const overrideRows = await db.workingHours.findMany({
        where: { businessId, staffId },
      });
      if (overrideRows.length > 0) {
        return overrideRows.map(toRow);
      }
    }
    const businessRows = await db.workingHours.findMany({
      where: { businessId, staffId: null },
    });
    return businessRows.map(toRow);
  }

  /**
   * Builds `slot-engine`'s `staffCandidates` input. When `staffId` is given,
   * a single candidate for that staff member. Otherwise: one candidate per
   * active staff member performing `serviceId` ("any staff"), or -- when no
   * staff perform it at all (business doesn't use per-staff assignment for
   * this service) -- a single business-level (`staffId: null`) candidate.
   */
  async buildCandidates(
    db: Db,
    businessId: string,
    serviceId: string,
    staffId?: string,
  ): Promise<StaffCandidate[]> {
    if (staffId) {
      return [{ staffId, hours: await this.hoursFor(db, businessId, staffId) }];
    }

    const staffIds = await this.staffPerformingService(
      db,
      businessId,
      serviceId,
    );
    if (staffIds.length === 0) {
      return [
        { staffId: null, hours: await this.hoursFor(db, businessId, null) },
      ];
    }

    const candidates: StaffCandidate[] = [];
    for (const id of staffIds) {
      candidates.push({
        staffId: id,
        hours: await this.hoursFor(db, businessId, id),
      });
    }
    return candidates;
  }

  /** PENDING/CONFIRMED bookings for `businessId` on the Asia/Baku calendar day `date`. */
  private async existingBookingsForDay(
    db: Db,
    businessId: string,
    date: string,
  ): Promise<Array<{ staffId: string | null; startsAt: Date; endsAt: Date }>> {
    const dayStart = bakuMidnightUtc(date);
    const dayEnd = bakuMidnightUtc(nextDateString(date));
    return db.booking.findMany({
      where: {
        businessId,
        status: { in: ['PENDING', 'CONFIRMED'] },
        startsAt: { gte: dayStart, lt: dayEnd },
      },
      select: { staffId: true, startsAt: true, endsAt: true },
    });
  }

  /** Bookable slots for a service/day, per the `slot-engine` contract. */
  async computeSlotsFor(
    params: ComputeSlotsParams,
    db: Db = this.prisma,
  ): Promise<Slot[]> {
    const staffCandidates = await this.buildCandidates(
      db,
      params.businessId,
      params.serviceId,
      params.staffId,
    );
    const existingBookings = await this.existingBookingsForDay(
      db,
      params.businessId,
      params.date,
    );
    return computeSlots({
      date: params.date,
      service: params.service,
      staffCandidates,
      existingBookings,
      now: params.now ?? this.clock.now(),
    });
  }

  /**
   * Per-day "is this date worth looking at" summary for a date range --
   * powers the booking wizard's date-strip availability dots. Deliberately
   * cheaper than calling `computeSlotsFor` once per date: `buildCandidates`
   * (staff/working-hours) is date-independent so it runs once, and the
   * existing-bookings lookup is a single range query sliced in memory per
   * day, instead of one DB round trip per date. `computeSlots` itself is
   * pure/I/O-free, so looping it locally over every date in range is cheap.
   */
  async computeAvailabilitySummary(
    params: ComputeAvailabilitySummaryParams,
    db: Db = this.prisma,
  ): Promise<AvailabilityDaySummary[]> {
    const staffCandidates = await this.buildCandidates(
      db,
      params.businessId,
      params.serviceId,
      params.staffId,
    );
    const dates = dateRange(params.from, params.to);

    const rangeStart = bakuMidnightUtc(params.from);
    const rangeEnd = bakuMidnightUtc(nextDateString(params.to));
    const bookingsInRange = await db.booking.findMany({
      where: {
        businessId: params.businessId,
        status: { in: ['PENDING', 'CONFIRMED'] },
        startsAt: { gte: rangeStart, lt: rangeEnd },
      },
      select: { staffId: true, startsAt: true, endsAt: true },
    });

    return dates.map((date) => {
      const dayStart = bakuMidnightUtc(date);
      const dayEnd = bakuMidnightUtc(nextDateString(date));
      const existingBookings = bookingsInRange.filter(
        (booking) => booking.startsAt >= dayStart && booking.startsAt < dayEnd,
      );
      const slots = computeSlots({
        date,
        service: params.service,
        staffCandidates,
        existingBookings,
        now: params.now,
      });
      return { date, hasSlots: slots.length > 0 };
    });
  }
}

function toRow(row: {
  weekday: number;
  startMin: number;
  endMin: number;
  breakStartMin: number | null;
  breakEndMin: number | null;
}): WorkingHoursRow {
  return {
    weekday: row.weekday,
    startMin: row.startMin,
    endMin: row.endMin,
    breakStartMin: row.breakStartMin,
    breakEndMin: row.breakEndMin,
  };
}

const TIME_ZONE = 'Asia/Baku';

/** UTC instant corresponding to Asia/Baku midnight on `dateStr` ("yyyy-MM-dd"). */
export function bakuMidnightUtc(dateStr: string): Date {
  return fromZonedTime(`${dateStr}T00:00:00`, TIME_ZONE);
}

/** The next calendar date string ("yyyy-MM-dd"), pure calendar-day arithmetic. */
export function nextDateString(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Every calendar date string ("yyyy-MM-dd") from `from` to `to`, inclusive. */
export function dateRange(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = nextDateString(date)) {
    dates.push(date);
  }
  return dates;
}
