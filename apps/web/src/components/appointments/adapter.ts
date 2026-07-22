import type { Locale } from "@rezerval/shared";

import { pickLocalized } from "@/lib/locale-fallback";

import type { DisplayBooking } from "./types";

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * `serviceNameAz`/`serviceNameRu`/`serviceNameEn` (the real
 * `CustomerBookingDto` shape) if present, localized az -> ru -> en (Global
 * Constraints); otherwise the older flat `serviceName` guess, for back
 * compat with `adapter.test.ts`'s fixtures and any caller still on the
 * pre-enrichment shape.
 */
function pickServiceName(raw: Record<string, unknown>, locale: Locale): string | null {
  const az = str(raw.serviceNameAz);
  if (az) {
    return pickLocalized({ az, ru: str(raw.serviceNameRu), en: str(raw.serviceNameEn) }, locale);
  }
  return str(raw.serviceName);
}

/**
 * Adapts a raw `GET /bookings/mine` row into `DisplayBooking`.
 *
 * `CustomerBookingDto` (`apps/api/src/bookings/bookings.service.ts`)
 * returns the business name under `businessPublicName` and the service
 * name split per-locale as `serviceNameAz`/`serviceNameRu`/`serviceNameEn`
 * -- both read here first. The `businessName`/`publicName`/`serviceName`
 * fallbacks below predate that enrichment landing (see
 * task-3.6-report.md's documented API gap) and are kept only for back
 * compat with existing fixtures/tests and as a defensive guess if a caller
 * ever passes a differently-shaped row; everything still comes back
 * `null` if truly absent, never fabricated.
 */
export function adaptBooking(
  raw: Record<string, unknown>,
  locale: Locale = "az",
): DisplayBooking {
  return {
    id: raw.id as string,
    businessId: raw.businessId as string,
    businessName: str(raw.businessPublicName) ?? str(raw.businessName) ?? str(raw.publicName),
    businessSlug: str(raw.businessSlug) ?? str(raw.slug),
    serviceId: raw.serviceId as string,
    serviceName: pickServiceName(raw, locale),
    staffId: str(raw.staffId),
    staffName: str(raw.staffName),
    startsAtIso: raw.startsAtIso as string,
    endsAtIso: raw.endsAtIso as string,
    status: raw.status as DisplayBooking["status"],
    priceAzn: num(raw.priceAzn) ?? 0,
    cancellationPolicyHours: num(raw.cancellationPolicyHours),
  };
}

export function adaptBookings(raw: unknown, locale: Locale = "az"): DisplayBooking[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
    .map((row) => adaptBooking(row, locale));
}
