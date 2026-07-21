import { addMinutes } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';

/**
 * Pure slot-computation engine. No I/O, no Prisma — every input is passed in
 * via SlotQuery. All business-hours minute offsets are interpreted as
 * Asia/Baku wall-clock minutes from midnight on `SlotQuery.date`; returned
 * slots are UTC Date instants.
 */

const TIME_ZONE = 'Asia/Baku';
const GRID_STEP_MIN = 15;

export interface WorkingHoursRow {
  weekday: number; // 0=Monday .. 6=Sunday, matching Prisma WorkingHours
  startMin: number;
  endMin: number;
  breakStartMin?: number | null;
  breakEndMin?: number | null;
}

export interface SlotQuery {
  date: string; // "2026-07-21" Asia/Baku calendar date
  service: { durationMin: number; bufferMin: number };
  staffCandidates: Array<{ staffId: string | null; hours: WorkingHoursRow[] }>;
  // staffId null = business-level (no staff)
  existingBookings: Array<{
    staffId: string | null;
    startsAt: Date;
    endsAt: Date;
  }>;
  // PENDING+CONFIRMED for that day
  now: Date;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
  staffId: string | null;
}

interface MinuteInterval {
  start: number;
  end: number;
}

/** Weekday of `dateStr` (a plain Asia/Baku calendar date), 0=Monday..6=Sunday. */
function weekdayOf(dateStr: string): number {
  const jsDay = new Date(`${dateStr}T00:00:00Z`).getUTCDay(); // 0=Sunday..6=Saturday
  return (jsDay + 6) % 7;
}

/** UTC instant corresponding to Asia/Baku midnight on `dateStr`. */
function bakuMidnightUtc(dateStr: string): Date {
  return fromZonedTime(`${dateStr}T00:00:00`, TIME_ZONE);
}

function minutesToDate(base: Date, minutes: number): Date {
  return addMinutes(base, minutes);
}

/** Splits a working-hours row into one or two minute intervals, break excluded. */
function intervalsForRow(row: WorkingHoursRow): MinuteInterval[] {
  if (row.startMin >= row.endMin) return [];

  const hasValidBreak =
    row.breakStartMin != null &&
    row.breakEndMin != null &&
    row.breakStartMin < row.breakEndMin &&
    row.breakStartMin >= row.startMin &&
    row.breakEndMin <= row.endMin;

  if (!hasValidBreak) {
    return [{ start: row.startMin, end: row.endMin }];
  }

  const breakStart = row.breakStartMin as number;
  const breakEnd = row.breakEndMin as number;
  const intervals: MinuteInterval[] = [];
  if (breakStart > row.startMin)
    intervals.push({ start: row.startMin, end: breakStart });
  if (row.endMin > breakEnd)
    intervals.push({ start: breakEnd, end: row.endMin });
  return intervals;
}

function rangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function slotsForCandidate(
  staffId: string | null,
  hours: WorkingHoursRow[],
  q: SlotQuery,
  base: Date,
  weekday: number,
): Slot[] {
  const totalMin = q.service.durationMin + q.service.bufferMin;
  const existingForStaff = q.existingBookings.filter(
    (b) => b.staffId === staffId,
  );
  const rows = hours.filter((h) => h.weekday === weekday);

  const results: Slot[] = [];
  for (const row of rows) {
    for (const interval of intervalsForRow(row)) {
      for (
        let start = interval.start;
        start + totalMin <= interval.end;
        start += GRID_STEP_MIN
      ) {
        const startsAt = minutesToDate(base, start);
        // Buffer contract: Slot.endsAt = start + duration + buffer (buffer
        // INCLUDED). This matches how stored bookings' endsAt already folds
        // in the buffer (see overlap check below and SlotQuery.existingBookings
        // doc) — callers persisting a booking from this slot must NOT re-add
        // bufferMin on top of `endsAt`.
        const endsAt = minutesToDate(base, start + totalMin);

        if (startsAt <= q.now) continue;

        const blocked = existingForStaff.some((b) =>
          rangesOverlap(startsAt, endsAt, b.startsAt, b.endsAt),
        );
        if (blocked) continue;

        results.push({ startsAt, endsAt, staffId });
      }
    }
  }
  return results;
}

/**
 * Returns the staffId with the fewest entries in `existing` among
 * `staffIds`; ties broken by staffId lexicographic ascending order.
 */
export function pickLeastLoaded(
  staffIds: string[],
  existing: { staffId: string | null }[],
): string {
  if (staffIds.length === 0) {
    throw new Error('pickLeastLoaded: staffIds must not be empty');
  }
  const counts = new Map<string, number>();
  for (const id of staffIds) counts.set(id, 0);
  for (const booking of existing) {
    if (booking.staffId != null && counts.has(booking.staffId)) {
      counts.set(booking.staffId, (counts.get(booking.staffId) as number) + 1);
    }
  }

  const sortedIds = [...staffIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  let winner = sortedIds[0];
  let winnerCount = counts.get(winner) as number;
  for (const id of sortedIds.slice(1)) {
    const count = counts.get(id) as number;
    if (count < winnerCount) {
      winner = id;
      winnerCount = count;
    }
  }
  return winner;
}

/**
 * 15-minute grid computation of bookable slots for a service/day, per
 * WorkingHoursRow intervals (breaks excluded), existing-booking overlap,
 * and past-time exclusion. When `staffCandidates` has more than one entry,
 * per-staff slots are unioned, deduped by startsAt, keeping the entry whose
 * staff has the fewest existing bookings that day (ties -> lexicographic
 * ascending staffId).
 */
export function computeSlots(q: SlotQuery): Slot[] {
  const weekday = weekdayOf(q.date);
  const base = bakuMidnightUtc(q.date);

  const perCandidate = q.staffCandidates.map((candidate) =>
    slotsForCandidate(candidate.staffId, candidate.hours, q, base, weekday),
  );
  const flat = perCandidate.flat();

  if (q.staffCandidates.length <= 1) {
    return flat.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }

  const groups = new Map<number, Slot[]>();
  for (const slot of flat) {
    const key = slot.startsAt.getTime();
    const group = groups.get(key);
    if (group) {
      group.push(slot);
    } else {
      groups.set(key, [slot]);
    }
  }

  const deduped: Slot[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      deduped.push(group[0]);
      continue;
    }
    const staffIds = group
      .map((s) => s.staffId)
      .filter((id): id is string => id !== null);
    if (staffIds.length === 0) {
      deduped.push(group[0]);
      continue;
    }
    const winnerId = pickLeastLoaded(staffIds, q.existingBookings);
    deduped.push(group.find((s) => s.staffId === winnerId) ?? group[0]);
  }

  return deduped.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
