import { apiFetch } from "@/lib/api";

import { normalizeBookings } from "./adapter";
import type { CalendarBooking } from "./types";

/** `GET /business/bookings?from=&to=` -- the owner calendar feed for `[from, to)`. */
export async function fetchCalendarBookings(from: Date, to: Date): Promise<CalendarBooking[]> {
  const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  const raw = await apiFetch<unknown>(`/business/bookings?${params.toString()}`);
  return normalizeBookings(raw);
}

export interface WalkInPayload {
  serviceId: string;
  staffId?: string;
  startsAtIso: string;
  walkInName: string;
  walkInPhone: string;
}

/** `POST /business/bookings` -- owner walk-in creation, always lands `CONFIRMED`. */
export async function createWalkIn(payload: WalkInPayload): Promise<CalendarBooking> {
  const raw = await apiFetch<unknown>("/business/bookings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const booking = normalizeBookings([raw])[0];
  if (!booking) {
    throw new Error("Malformed walk-in booking response");
  }
  return booking;
}

async function postAction(bookingId: string, action: string): Promise<CalendarBooking> {
  const raw = await apiFetch<unknown>(`/bookings/${bookingId}/${action}`, { method: "POST" });
  const booking = normalizeBookings([raw])[0];
  if (!booking) {
    throw new Error(`Malformed ${action} response`);
  }
  return booking;
}

export const confirmBooking = (bookingId: string) => postAction(bookingId, "confirm");
export const completeBooking = (bookingId: string) => postAction(bookingId, "complete");
export const noShowBooking = (bookingId: string) => postAction(bookingId, "no-show");
export const cancelBooking = (bookingId: string) => postAction(bookingId, "cancel");

export interface ReschedulePayload {
  startsAtIso: string;
  staffId?: string;
}

/** `POST /bookings/:id/reschedule` -- 409 `SLOT_TAKEN` on conflict. */
export async function rescheduleBooking(
  bookingId: string,
  payload: ReschedulePayload,
): Promise<CalendarBooking> {
  const raw = await apiFetch<unknown>(`/bookings/${bookingId}/reschedule`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const booking = normalizeBookings([raw])[0];
  if (!booking) {
    throw new Error("Malformed reschedule response");
  }
  return booking;
}
