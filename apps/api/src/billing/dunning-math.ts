import { bakuDateOf } from './billing-math';

/**
 * Pure day-age math for the dunning state machine. No I/O, no Prisma, no
 * Nest DI -- mirrors `billing-math.ts`'s style so it's exhaustively unit
 * testable without a database or clock mocking beyond passing `Date`s in.
 */

/**
 * Whole Asia/Baku *calendar days* between `issuedAt` and `now` -- i.e. how
 * many Baku midnights have passed since the invoice was issued. The
 * issuance day itself is age 0; the day after is age 1, and so on.
 *
 * Deliberately calendar-day arithmetic, not a 24h-bucket diff: an invoice
 * issued at 05:00 Baku and checked at 04:59 Baku the next day is still age
 * 0 by wall-clock hours, but *is* a new Baku calendar day, so this returns
 * 1 -- matching `DunningService`'s "grace runs from invoice issue date,
 * using invoice age in whole days (Baku calendar days)" contract. Can
 * legitimately go negative if `now` is before `issuedAt` (never happens in
 * production; harmless if it does -- every dunning threshold is `>= 1`).
 */
export function ageInBakuDays(issuedAt: Date, now: Date): number {
  const issued = bakuDateOf(issuedAt);
  const today = bakuDateOf(now);
  const issuedUtcMidnight = Date.UTC(issued.y, issued.m - 1, issued.d);
  const todayUtcMidnight = Date.UTC(today.y, today.m - 1, today.d);
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((todayUtcMidnight - issuedUtcMidnight) / msPerDay);
}
