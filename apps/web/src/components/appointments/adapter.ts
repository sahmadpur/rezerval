import type { DisplayBooking } from "./types";

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Adapts a raw `GET /bookings/mine` row into `DisplayBooking`.
 *
 * **API gap (see task-3.6-report.md):** as of this task, `BookingResponseDto`
 * (`apps/api/src/bookings/bookings.service.ts`) only returns
 * `{ id, businessId, serviceId, staffId, startsAtIso, endsAtIso, status,
 * priceAzn, createdAtIso, ... }` -- it does NOT include a business
 * name/slug, service/staff name, or `cancellationPolicyHours`, even though
 * this task's brief assumed those fields. There is also no customer-facing
 * "look up a business by id" endpoint to backfill them (the public surface
 * only supports lookup by slug, and slug isn't in the booking row either).
 *
 * This adapter reads those richer fields defensively -- by several
 * plausible names -- so the UI upgrades automatically the day the API adds
 * them, without ever fabricating data: everything not present comes back
 * `null` and callers render an explicit fallback (translated placeholder
 * text, or "don't gate the cancel window" for `cancellationPolicyHours`).
 */
export function adaptBooking(raw: Record<string, unknown>): DisplayBooking {
  return {
    id: raw.id as string,
    businessId: raw.businessId as string,
    businessName: str(raw.businessName) ?? str(raw.publicName),
    businessSlug: str(raw.businessSlug) ?? str(raw.slug),
    serviceId: raw.serviceId as string,
    serviceName: str(raw.serviceName),
    staffId: str(raw.staffId),
    staffName: str(raw.staffName),
    startsAtIso: raw.startsAtIso as string,
    endsAtIso: raw.endsAtIso as string,
    status: raw.status as DisplayBooking["status"],
    priceAzn: num(raw.priceAzn) ?? 0,
    cancellationPolicyHours: num(raw.cancellationPolicyHours),
  };
}

export function adaptBookings(raw: unknown): DisplayBooking[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
    .map(adaptBooking);
}
