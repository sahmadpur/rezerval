import type { BookingStatus } from "@rezerval/shared";

import type { CalendarBooking } from "./types";

const BOOKING_STATUSES: readonly BookingStatus[] = [
  "PENDING",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED_BY_CUSTOMER",
  "CANCELLED_BY_BUSINESS",
  "NO_SHOW",
];

function isBookingStatus(value: unknown): value is BookingStatus {
  return typeof value === "string" && (BOOKING_STATUSES as string[]).includes(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function nullableStr(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Defensively adapts one raw `GET /business/bookings` row into a
 * `CalendarBooking`. Per the task contract note, the API's exact field
 * names should match `OwnerBookingDto`, but every field is re-validated
 * here (not just type-asserted) so a shape drift degrades gracefully
 * (missing display fields, never a crash) instead of breaking the whole
 * calendar render. Returns `null` for rows missing the load-bearing fields
 * (`id`/`startsAtIso`/`endsAtIso`/`status`) — such a row can't be
 * positioned on the grid at all.
 */
export function normalizeBooking(raw: unknown): CalendarBooking | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;

  if (
    typeof r.id !== "string" ||
    typeof r.startsAtIso !== "string" ||
    typeof r.endsAtIso !== "string" ||
    !isBookingStatus(r.status)
  ) {
    return null;
  }

  return {
    id: r.id,
    serviceId: str(r.serviceId),
    staffId: nullableStr(r.staffId),
    startsAtIso: r.startsAtIso,
    endsAtIso: r.endsAtIso,
    status: r.status,
    priceAzn: typeof r.priceAzn === "number" ? r.priceAzn : 0,
    serviceNameAz: str(r.serviceNameAz),
    staffName: nullableStr(r.staffName),
    customerName: nullableStr(r.customerName),
    customerPhone: nullableStr(r.customerPhone),
    walkInName: nullableStr(r.walkInName),
    walkInPhone: nullableStr(r.walkInPhone),
  };
}

/** Adapts a `GET /business/bookings` array response, dropping unparseable rows. */
export function normalizeBookings(raw: unknown): CalendarBooking[] {
  if (!Array.isArray(raw)) return [];
  const result: CalendarBooking[] = [];
  for (const row of raw) {
    const booking = normalizeBooking(row);
    if (booking) result.push(booking);
  }
  return result;
}

/** Whether `status` is one of the two cancelled states (stone + line-through treatment). */
export function isCancelled(status: BookingStatus): boolean {
  return status === "CANCELLED_BY_CUSTOMER" || status === "CANCELLED_BY_BUSINESS";
}

/** The name to show on a booking card / action sheet: customer first, walk-in second. */
export function displayName(booking: CalendarBooking): string {
  return booking.customerName ?? booking.walkInName ?? "";
}

/** The phone to show on a booking card / action sheet: customer first, walk-in second. */
export function displayPhone(booking: CalendarBooking): string | null {
  return booking.customerPhone ?? booking.walkInPhone ?? null;
}

// --- Working-hours day bounds -------------------------------------------------

export interface DayBounds {
  startMin: number;
  endMin: number;
}

/** `08:00`-`20:00`, used whenever the business hasn't configured working hours. */
export const DEFAULT_DAY_BOUNDS: DayBounds = { startMin: 480, endMin: 1200 };

interface RawHoursRow {
  staffId?: unknown;
  weekday: number;
  startMin: number;
  endMin: number;
}

function isHoursRow(value: unknown): value is RawHoursRow {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { weekday?: unknown }).weekday === "number" &&
    typeof (value as { startMin?: unknown }).startMin === "number" &&
    typeof (value as { endMin?: unknown }).endMin === "number"
  );
}

function isBusinessLevel(row: RawHoursRow): boolean {
  return row.staffId === null || row.staffId === undefined;
}

/**
 * Computes the grid's day bounds (business day start/end, in
 * minutes-from-midnight) from `GET /businesses/mine`'s `workingHours`
 * field. Business-wide rows only (staff-specific overrides don't affect
 * the shared grid's row range) -- widest span across all open weekdays, so
 * every day/week column lines up on one consistent set of rows.
 *
 * Tolerates both shapes seen in this codebase (see
 * `business-settings/adapter.ts#normalizeWorkingHours` for the same
 * ambiguity on the settings side): a flat array with nullable `staffId`,
 * or `{ businessHours: [...], staffOverrides: [...] }`. Falls back to
 * `DEFAULT_DAY_BOUNDS` when there's nothing usable.
 */
export function computeDayBounds(raw: unknown): DayBounds {
  const rows: RawHoursRow[] = [];

  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (isHoursRow(row) && isBusinessLevel(row)) rows.push(row);
    }
  } else if (raw && typeof raw === "object" && "businessHours" in raw) {
    const businessHours = (raw as { businessHours?: unknown }).businessHours;
    if (Array.isArray(businessHours)) {
      for (const row of businessHours) {
        if (isHoursRow(row)) rows.push(row);
      }
    }
  }

  if (rows.length === 0) return { ...DEFAULT_DAY_BOUNDS };

  const startMin = Math.floor(Math.min(...rows.map((r) => r.startMin)) / 15) * 15;
  const endMin = Math.ceil(Math.max(...rows.map((r) => r.endMin)) / 15) * 15;

  if (startMin >= endMin) return { ...DEFAULT_DAY_BOUNDS };
  return { startMin, endMin };
}
