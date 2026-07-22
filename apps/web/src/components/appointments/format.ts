import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";

/** Platform-wide display timezone (Global Constraints: Asia/Baku, UTC+4, no DST). */
const BAKU_TZ = "Asia/Baku";

/**
 * `dd.MM.yyyy HH:mm` in Asia/Baku -- used for appointment timestamps and the
 * "cancellable until" caption. Kept local to this component group (rather
 * than added to the shared `@/lib/format.ts`, which parallel in-flight
 * tasks may also be touching) but mirrors `formatDdMmYyyy`'s convention
 * there exactly.
 */
export function formatDdMmYyyyHHmm(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "dd.MM.yyyy HH:mm");
}

/** `dd.MM.yyyy` in Asia/Baku -- date line of the appointment card's ledger stub. */
export function formatDdMmYyyy(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "dd.MM.yyyy");
}

/** `dd.MM` -- compact day label for the reschedule date strip. */
export function formatDdMm(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "dd.MM");
}

/** `HH:mm` in Asia/Baku -- slot grid button labels. */
export function formatHHmm(iso: string): string {
  return format(toZonedTime(iso, BAKU_TZ), "HH:mm");
}

/** `yyyy-MM-dd` in Asia/Baku -- the slots endpoint's `date` query param format. */
export function toBakuDateString(date: Date): string {
  return format(toZonedTime(date, BAKU_TZ), "yyyy-MM-dd");
}
