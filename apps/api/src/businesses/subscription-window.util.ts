import { addMonths } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

/** Global Constraints: "Timezone for all business logic: Asia/Baku (UTC+4, no DST)". */
const BAKU_TZ = 'Asia/Baku';

export interface SubscriptionWindow {
  trialEndsAt: Date;
  currentPeriodEnd: Date;
  billingAnchorDay: number;
}

/**
 * Bootstraps a new business's `Subscription` window (Task 2.1 contract):
 * `trialEndsAt` = +3 calendar months, `currentPeriodEnd` = +1 calendar
 * month, `billingAnchorDay` = the day-of-month `now` falls on -- all
 * evaluated against the Asia/Baku wall clock (not UTC, not the host
 * machine's local timezone), since the Baku calendar date can differ from
 * the UTC calendar date near midnight UTC (Baku is UTC+4).
 *
 * `toZonedTime`/`fromZonedTime` (not plain `date-fns` on `now` directly) are
 * required here: `date-fns`'s calendar math (`addMonths`, `getDate`, ...)
 * reads a `Date`'s *local* (host-machine-timezone) getters, which have
 * nothing to do with Asia/Baku unless the host happens to run in that zone.
 * `toZonedTime` produces a `Date` whose local getters yield the Baku
 * wall-clock fields regardless of host timezone; `fromZonedTime` does the
 * reverse conversion back to a real UTC instant.
 */
export function computeSubscriptionWindow(now: Date): SubscriptionWindow {
  const bakuNow = toZonedTime(now, BAKU_TZ);
  const billingAnchorDay = bakuNow.getDate();

  const trialEndsAt = fromZonedTime(addMonths(bakuNow, 3), BAKU_TZ);
  const currentPeriodEnd = fromZonedTime(addMonths(bakuNow, 1), BAKU_TZ);

  return { trialEndsAt, currentPeriodEnd, billingAnchorDay };
}
