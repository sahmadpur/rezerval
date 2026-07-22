"use client";

import { useTranslations } from "next-intl";

import { CalendarGrid, type CalendarGridProps } from "./calendar-grid";
import type { CalendarBooking, CalendarColumn, CalendarStaff } from "./types";

export interface DayViewProps extends Omit<CalendarGridProps, "columns" | "bookingsByColumn"> {
  dateKey: string;
  staff: CalendarStaff[];
  bookings: CalendarBooking[];
}

/**
 * One column per active staff member; a single unnamed column when the
 * business has no staff configured. A booking whose `staffId` doesn't
 * match any visible column (defensive: shouldn't normally happen once a
 * booking is placed, since "any staff" assignment always resolves to a
 * concrete staff member at creation time) falls back into the first
 * column rather than silently disappearing.
 */
export function DayView({ dateKey, staff, bookings, ...gridProps }: DayViewProps) {
  const t = useTranslations("business.calendar");
  const activeStaff = staff.filter((member) => member.isActive);

  const columns: CalendarColumn[] =
    activeStaff.length > 0
      ? activeStaff.map((member) => ({
          key: member.id,
          label: member.name,
          dateKey,
          staffId: member.id,
        }))
      : [{ key: "all", label: t("title"), dateKey }];

  const bookingsByColumn = new Map<string, CalendarBooking[]>();
  for (const column of columns) bookingsByColumn.set(column.key, []);

  for (const booking of bookings) {
    const column = columns.find((c) => c.staffId === booking.staffId) ?? columns[0];
    bookingsByColumn.get(column.key)?.push(booking);
  }

  return <CalendarGrid columns={columns} bookingsByColumn={bookingsByColumn} {...gridProps} />;
}
