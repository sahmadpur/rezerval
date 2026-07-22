import { addDays, format, startOfWeek } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

/** Platform-wide business timezone (Global Constraints: Asia/Baku, UTC+4, no DST). */
export const BAKU_TZ = "Asia/Baku";

/** Grid row granularity, in minutes. */
export const ROW_MINUTES = 15;

/** `yyyy-MM-dd` calendar date key for `date`, as seen on the wall clock in Asia/Baku. */
export function bakuDateKey(date: Date): string {
  return format(toZonedTime(date, BAKU_TZ), "yyyy-MM-dd");
}

/** The UTC instant of `dateKey`'s local midnight in Asia/Baku. */
export function bakuMidnightUtc(dateKey: string): Date {
  return fromZonedTime(`${dateKey}T00:00:00`, BAKU_TZ);
}

/** `dateKey` shifted by `days` (Baku calendar days). */
export function addBakuDays(dateKey: string, days: number): string {
  const zoned = toZonedTime(bakuMidnightUtc(dateKey), BAKU_TZ);
  return format(addDays(zoned, days), "yyyy-MM-dd");
}

/** Monday of the Baku-local week containing `dateKey`. */
export function startOfBakuWeek(dateKey: string): string {
  const zoned = toZonedTime(bakuMidnightUtc(dateKey), BAKU_TZ);
  return format(startOfWeek(zoned, { weekStartsOn: 1 }), "yyyy-MM-dd");
}

/** Today's Baku calendar date key. */
export function todayBakuDateKey(now: Date = new Date()): string {
  return bakuDateKey(now);
}

/**
 * Combines a Baku calendar date (`dateKey`, `yyyy-MM-dd`) with
 * minutes-from-midnight wall-clock time into the UTC ISO instant the API
 * expects for `startsAtIso`/reschedule payloads.
 */
export function cellToIso(dateKey: string, minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return fromZonedTime(`${dateKey}T${hh}:${mm}:00`, BAKU_TZ).toISOString();
}

/** Minutes-from-midnight, Baku wall-clock, that `iso` falls at. */
export function isoToBakuMinutes(iso: string): number {
  const zoned = toZonedTime(iso, BAKU_TZ);
  return zoned.getHours() * 60 + zoned.getMinutes();
}

/** `HH:mm` label for a minutes-from-midnight value. */
export function minutesToLabel(minutes: number): string {
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** Snaps `minutes` to the nearest `ROW_MINUTES` boundary, clamped to `[min, max]`. */
export function snapToRow(minutes: number, min: number, max: number): number {
  const snapped = Math.round(minutes / ROW_MINUTES) * ROW_MINUTES;
  return Math.min(Math.max(snapped, min), max - ROW_MINUTES);
}
