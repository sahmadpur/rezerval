"use client";

import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

import { CalendarGrid, type CalendarGridProps } from "./calendar-grid";
import { addBakuDays, BAKU_TZ, bakuDateKey, bakuMidnightUtc } from "./time";
import type { CalendarBooking, CalendarColumn } from "./types";

export interface WeekViewProps extends Omit<CalendarGridProps, "columns" | "bookingsByColumn"> {
  /** Monday of the visible week (Baku calendar date key). */
  weekStartDateKey: string;
  bookings: CalendarBooking[];
}

/**
 * Seven day columns, single-lane each (no per-staff split in week view --
 * `assignLanes` in `calendar-grid.tsx` still splits genuinely overlapping
 * bookings within a day so nothing is hidden). Dropping a card here
 * reschedules to that day with no staff reassignment (columns carry no
 * `staffId`), per the brief's "staff from the dropped column" rule.
 */
export function WeekView({ weekStartDateKey, bookings, ...gridProps }: WeekViewProps) {
  const columns: CalendarColumn[] = Array.from({ length: 7 }, (_, i) => {
    const dateKey = addBakuDays(weekStartDateKey, i);
    const label = format(toZonedTime(bakuMidnightUtc(dateKey), BAKU_TZ), "dd.MM");
    return { key: dateKey, label, dateKey };
  });

  const bookingsByColumn = new Map<string, CalendarBooking[]>();
  for (const column of columns) bookingsByColumn.set(column.key, []);

  for (const booking of bookings) {
    const dateKey = bakuDateKey(new Date(booking.startsAtIso));
    bookingsByColumn.get(dateKey)?.push(booking);
  }

  return <CalendarGrid columns={columns} bookingsByColumn={bookingsByColumn} {...gridProps} />;
}
