import type { BusinessCategory } from "@rezerval/shared";

/**
 * Local response DTOs for the public directory + booking flow (Task 3.4).
 * Mirrors the *actual* `apps/api` response shapes (see
 * `apps/api/src/businesses/businesses.service.ts` `BusinessPublicDto` /
 * `BusinessProfileDto` and `apps/api/src/bookings/bookings.service.ts`
 * `AvailabilitySlotDto` / `SlotsResponse` / `BookingResponseDto`) --
 * following the same "local to this task" convention the API side uses:
 * only cross-app request/response contracts frozen in `@rezerval/shared`
 * belong there, and this task must not edit that package.
 */

/** `GET /public/businesses` list item -- one entry of the plain array response. */
export interface BusinessDirectoryItem {
  id: string;
  slug: string;
  publicName: string;
  category: BusinessCategory;
  city: string;
  street: string;
  lat?: number | null;
  lng?: number | null;
  logoPath?: string | null;
  descriptionAz?: string | null;
  descriptionRu?: string | null;
  descriptionEn?: string | null;
  services: Array<{
    id: string;
    nameAz: string;
    nameRu?: string | null;
    nameEn?: string | null;
    durationMin: number;
    priceAzn: number;
    bufferMin: number;
  }>;
}

/** `GET /public/businesses/:slug` -- already localized to the `?locale=` query param. */
export interface BusinessProfileService {
  id: string;
  name: string;
  durationMin: number;
  priceAzn: number;
  bufferMin: number;
}

export interface BusinessProfileStaff {
  id: string;
  name: string;
}

export interface BusinessProfile {
  id: string;
  slug: string;
  publicName: string;
  category: BusinessCategory;
  city: string;
  street: string;
  lat: number | null;
  lng: number | null;
  logoPath: string | null;
  description: string;
  services: BusinessProfileService[];
  staff: BusinessProfileStaff[];
  acceptingBookings: boolean;
}

/** `GET /public/businesses/:slug/slots` -- one available slot. */
export interface AvailabilitySlot {
  startsAtIso: string;
  endsAtIso: string;
  staffId?: string;
}

/** `GET /public/businesses/:slug/slots` response: either a slot array, or a
 * `{ acceptingBookings: false }` marker when the business isn't ACTIVE. */
export type SlotsResponse = AvailabilitySlot[] | { acceptingBookings: false; slots: [] };

export function isNotAcceptingSlotsResponse(
  res: SlotsResponse,
): res is { acceptingBookings: false; slots: [] } {
  return !Array.isArray(res);
}

/** `GET /public/businesses/:slug/slots/availability-summary` -- one date's
 * has-any-open-slot flag (the booking wizard date-strip's availability dots). */
export interface AvailabilityDaySummary {
  date: string;
  hasSlots: boolean;
}

/** Same `{ acceptingBookings: false }` marker convention as `SlotsResponse`. */
export type AvailabilitySummaryResponse =
  | AvailabilityDaySummary[]
  | { acceptingBookings: false; days: [] };

export function isNotAcceptingSummaryResponse(
  res: AvailabilitySummaryResponse,
): res is { acceptingBookings: false; days: [] } {
  return !Array.isArray(res);
}

/** `POST /bookings` request body. */
export interface BookingCreatePayload {
  businessSlug: string;
  serviceId: string;
  staffId?: string;
  startsAtIso: string;
  fin?: string;
}

/** `POST /bookings` 201 response. */
export interface BookingResponse {
  id: string;
  businessId: string;
  serviceId: string;
  staffId: string | null;
  customerId: string | null;
  walkInName: string | null;
  walkInPhone: string | null;
  startsAtIso: string;
  endsAtIso: string;
  status: string;
  priceAzn: number;
  createdAtIso: string;
}

/** `details` payload of a 409 `SLOT_TAKEN` `ApiError`. */
export interface SlotTakenDetails {
  alternatives: AvailabilitySlot[];
}

/** `GET /public/stats/today-availability` -- real, platform-wide open-slot
 * count (the landing hero + auth panel's non-business-specific stand-in for
 * the per-business "next available" line). */
export interface OpenSlotsTodayResponse {
  openSlots: number;
}
