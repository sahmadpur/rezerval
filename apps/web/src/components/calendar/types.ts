import type { BookingStatus } from "@rezerval/shared";

/**
 * Owner calendar feed row (`GET /business/bookings`), matching
 * `OwnerBookingDto` in `apps/api/src/bookings/bookings.service.ts`. Every
 * field is re-validated defensively in `adapter.ts#normalizeBooking` rather
 * than trusted blindly, since this type is only a compile-time contract.
 */
export interface CalendarBooking {
  id: string;
  serviceId: string;
  staffId: string | null;
  startsAtIso: string;
  endsAtIso: string;
  status: BookingStatus;
  priceAzn: number;
  serviceNameAz: string;
  staffName: string | null;
  customerName: string | null;
  customerPhone: string | null;
  walkInName: string | null;
  walkInPhone: string | null;
}

/** A service the business offers, for the walk-in dialog's service select. */
export interface CalendarService {
  id: string;
  nameAz: string;
  nameRu?: string | null;
  nameEn?: string | null;
  durationMin: number;
  priceAzn: number;
  isActive: boolean;
}

/** A staff member, for grid columns and the walk-in dialog's staff select. */
export interface CalendarStaff {
  id: string;
  name: string;
  isActive: boolean;
  serviceIds: string[];
}

/** One grid column: a staff member (day view) or a calendar day (week view). */
export interface CalendarColumn {
  /** Stable React key. */
  key: string;
  /** Column header label. */
  label: string;
  /** Baku calendar date (`yyyy-MM-dd`) this column's cells belong to. */
  dateKey: string;
  /** Staff to assign when booking/rescheduling into this column; absent = "any staff". */
  staffId?: string;
}

/** Where a card was dropped, or an empty cell was clicked. */
export interface CalendarCellTarget {
  dateKey: string;
  /** Minutes-from-midnight, Baku wall-clock, snapped to the 15-minute grid. */
  minutes: number;
  staffId?: string;
}
