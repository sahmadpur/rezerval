import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { Plan, Prisma } from '@prisma/client';

/**
 * Pure billing-date/money math. No I/O, no Prisma client, no Nest DI --
 * every input is passed in explicitly so this module is exhaustively unit
 * testable without a database or clock mocking beyond passing `Date`s in.
 *
 * All wall-clock reasoning (which calendar day is "today", which day a
 * plan anchors billing to) happens in Asia/Baku (UTC+4, no DST). Every
 * `Date` returned represents a Baku midnight, stored as the equivalent UTC
 * instant -- exactly what Prisma will persist into a `timestamp` column.
 */

const TIME_ZONE = 'Asia/Baku';

/** Monthly price (AZN) per plan, before discount/VAT. */
const PLAN_PRICE_AZN: Record<Plan, number> = {
  STANDARD: 30,
  PREMIUM: 50,
};

/** Baku-local calendar date, 1-indexed month (unlike JS Date's monthIdx0). */
export interface BakuDate {
  y: number;
  m: number;
  d: number;
}

/** Number of days in `year`/`monthIdx0` (JS Date convention, 0=January). */
function daysInMonth(year: number, monthIdx0: number): number {
  // Day 0 of "next month" is the last day of `monthIdx0`.
  return new Date(Date.UTC(year, monthIdx0 + 1, 0)).getUTCDate();
}

/** UTC instant corresponding to Asia/Baku midnight on the given calendar date. */
function bakuMidnightUtc(year: number, monthIdx0: number, day: number): Date {
  const mm = String(monthIdx0 + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return fromZonedTime(`${year}-${mm}-${dd}T00:00:00`, TIME_ZONE);
}

/**
 * Reads the Asia/Baku wall-clock calendar date encoded by a UTC instant.
 *
 * `toZonedTime` (date-fns-tz) encodes the target-zone wall-clock date/time
 * into the returned `Date` via *local* setters (`setFullYear`/`setHours`),
 * so it must be read back with the matching *local* getters -- that
 * encode/decode pair cancels out the current process's system timezone,
 * which is what makes this correct regardless of what `TZ` the process
 * happens to run under (verified: identical result under default, `UTC`,
 * and `America/New_York` process timezones). Using the UTC getters here
 * instead would silently depend on the system timezone matching Baku.
 */
export function bakuDateOf(instant: Date): BakuDate {
  const zoned = toZonedTime(instant, TIME_ZONE);
  return {
    y: zoned.getFullYear(),
    m: zoned.getMonth() + 1,
    d: zoned.getDate(),
  };
}

/**
 * The calendar day billing anchors to for `year`/`monthIdx0`, clamping
 * `anchorDay` down to the last day of a short month (e.g. anchor 31 in
 * April -> 30; anchor 31/30/29 in February -> 28, or 29 in a leap year).
 */
function clampedAnchorDay(
  anchorDay: number,
  year: number,
  monthIdx0: number,
): number {
  return Math.min(anchorDay, daysInMonth(year, monthIdx0));
}

/**
 * The billing date for `year`/`monthIdx0` given a subscription's
 * `anchorDay` (1..31), clamped to the last real day of that month.
 * Returns Asia/Baku midnight as a UTC `Date`.
 */
export function billingDateForMonth(
  anchorDay: number,
  year: number,
  monthIdx0: number,
): Date {
  const day = clampedAnchorDay(anchorDay, year, monthIdx0);
  return bakuMidnightUtc(year, monthIdx0, day);
}

/**
 * True when `todayBaku` (Asia/Baku calendar date, 1-indexed month) is the
 * billing day for `anchorDay` in that month -- i.e. `todayBaku.d` equals
 * the anchor day clamped to that month's length. A short month (e.g.
 * anchor 31 in a 30-day month) bills on its last day instead.
 */
export function isBillingDay(anchorDay: number, todayBaku: BakuDate): boolean {
  const anchored = clampedAnchorDay(anchorDay, todayBaku.y, todayBaku.m - 1);
  return todayBaku.d === anchored;
}

/**
 * Which trial month (1..3) `periodStart` falls in, counted from
 * `registrationLikeAnchor`'s Asia/Baku calendar month, or `null` once
 * `periodStart` has reached/passed `trialEndsAt` (trial over).
 */
export function trialMonthNumber(
  trialEndsAt: Date,
  periodStart: Date,
  registrationLikeAnchor: Date,
): number | null {
  if (periodStart.getTime() >= trialEndsAt.getTime()) return null;

  const p = bakuDateOf(periodStart);
  const r = bakuDateOf(registrationLikeAnchor);
  const monthsDiff = (p.y - r.y) * 12 + (p.m - r.m);
  return monthsDiff + 1;
}

/**
 * Invoice amount (AZN, 2dp) for `plan` after `discountPercent` (0..100),
 * or exactly `0.00` while `inTrial` regardless of plan/discount.
 */
export function invoiceAmount(
  plan: Plan,
  discountPercent: number,
  inTrial: boolean,
): Prisma.Decimal {
  if (inTrial) return new Prisma.Decimal('0.00');

  const base = new Prisma.Decimal(PLAN_PRICE_AZN[plan]);
  const discounted = base.mul(100 - discountPercent).div(100);
  return discounted.toDecimalPlaces(2);
}

/** Formats an invoice number, e.g. `nextInvoiceNumber(2026, 123) -> "INV-2026-000123"`. */
export function nextInvoiceNumber(year: number, seq: number): string {
  return `INV-${year}-${String(seq).padStart(6, '0')}`;
}
