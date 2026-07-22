import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

/** Platform-wide display timezone (Global Constraints: Asia/Baku, UTC+4, no DST). */
const BAKU_TZ = "Asia/Baku";

/**
 * `dd.MM.yyyy` in Asia/Baku -- the platform-wide date display format
 * (mirrors `apps/api/src/billing/templates/invoice.html.ts#formatDdMmYyyyBaku`).
 * Accepts an ISO timestamp string (as returned by every `*Iso` DTO field).
 */
export function formatDdMmYyyy(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "dd.MM.yyyy");
}

/** `30.00 AZN` -- the platform-wide money display format. */
export function formatAzn(amount: number): string {
  return `${amount.toFixed(2)} AZN`;
}

/** `dd.MM.yyyy HH:mm` in Asia/Baku -- used by the admin audit log table. */
export function formatDdMmYyyyHm(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "dd.MM.yyyy HH:mm");
}

/**
 * `HH:mm` in Asia/Baku -- the booking flow's slot/time display format
 * (Global Constraints: all customer-facing times are Baku wall-clock time).
 * Accepts an ISO timestamp string (as returned by every `*Iso` DTO field).
 */
export function formatTimeHHmm(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "HH:mm");
}

/** `yyyy-MM-dd` in Asia/Baku -- the wall-clock calendar date the API's
 * `date=` slot query params expect. */
export function toBakuDateString(date: Date): string {
  return format(toZonedTime(date, BAKU_TZ), "yyyy-MM-dd");
}
