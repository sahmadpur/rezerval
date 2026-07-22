import { BadRequestException, Injectable } from '@nestjs/common';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import {
  BusinessStatus,
  InvoiceStatus,
  Plan,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { invoiceAmount } from '../billing/billing-math';

const TIME_ZONE = 'Asia/Baku';

/** Subscription statuses counted as "paying" for MRR (Global Constraints resolution: TRIAL and LOCKED are not). */
const MRR_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.GRACE,
];

const BUSINESS_STATUSES: BusinessStatus[] = [
  BusinessStatus.ACTIVE,
  BusinessStatus.READ_ONLY,
  BusinessStatus.DISABLED,
];
const PLANS: Plan[] = [Plan.STANDARD, Plan.PREMIUM];
const INVOICE_STATUSES: InvoiceStatus[] = [
  InvoiceStatus.PAID,
  InvoiceStatus.FREE_PERIOD,
  InvoiceStatus.UNPAID,
  InvoiceStatus.OVERDUE,
  InvoiceStatus.VOID,
];

export interface AdminStatsDto {
  /** The (possibly defaulted) `YYYY-MM` this response was computed for. */
  month: string;
  /** Current snapshot, not month-scoped -- there's no history table to reconstruct a past-month snapshot from. */
  businessesByStatus: Record<BusinessStatus, number>;
  /** Current snapshot, not month-scoped -- same caveat as `businessesByStatus`. */
  businessesByPlan: Record<Plan, number>;
  /** Current MRR (not month-scoped), 2dp, e.g. `"1234.00"`. */
  mrr: string;
  /** Invoices whose `periodStart` falls within `month`, grouped by status. */
  invoiceStatusBreakdown: Record<InvoiceStatus, number>;
  /** See `AdminStatsService.getStats` doc for how this is approximated. */
  churn: number;
}

function zeroRecord<K extends string>(keys: K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

/** `YYYY-MM` for `instant`'s Asia/Baku calendar month. */
function currentBakuMonth(instant: Date): string {
  const zoned = toZonedTime(instant, TIME_ZONE);
  return `${zoned.getFullYear()}-${String(zoned.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * `[start, end)` UTC instants bounding `month`'s Asia/Baku calendar month
 * (`start` = that month's 1st at Baku midnight, `end` = the following
 * month's 1st at Baku midnight). Throws a `BadRequestException` matching
 * the project-wide error shape if `month` isn't `YYYY-MM`.
 */
function bakuMonthRange(month: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) {
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      message: 'month must be in YYYY-MM format',
    });
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const start = fromZonedTime(`${match[1]}-${match[2]}-01T00:00:00`, TIME_ZONE);
  const nextY = m === 12 ? y + 1 : y;
  const nextM = m === 12 ? 1 : m + 1;
  const end = fromZonedTime(
    `${nextY}-${String(nextM).padStart(2, '0')}-01T00:00:00`,
    TIME_ZONE,
  );
  return { start, end };
}

/**
 * Business logic behind `GET /admin/stats` (Task 5.3): the platform-wide
 * numbers on the admin dashboard. Every query excludes `isTestAccount`
 * businesses (Global Constraints resolution: test/manually-created
 * accounts must never inflate real platform metrics).
 */
@Injectable()
export class AdminStatsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `month` defaults to the current Asia/Baku calendar month.
   *
   * `businessesByStatus`/`businessesByPlan`/`mrr` are a *current* snapshot
   * (not month-scoped) -- there's no history table to reconstruct what
   * those looked like in a past month, so they always reflect "right now"
   * regardless of which `month` is requested.
   *
   * `invoiceStatusBreakdown` is scoped to invoices whose `periodStart`
   * falls in `month`.
   *
   * `churn` is APPROXIMATED (no subscription/business status-history
   * table exists yet): a subscription counts as churn if its `status` is
   * currently `LOCKED` *and* its `updatedAt` falls within `month` (i.e. the
   * most recent write to that row -- presumed to be the LOCKED transition
   * -- happened in `month`); a business counts as churn if its `status` is
   * currently `DISABLED` *and* its `updatedAt` falls within `month`, same
   * reasoning. `churn` is the sum of both counts. This can over-count (a
   * business whose subscription both entered LOCKED and was separately
   * disabled in the same month counts twice) and can misattribute a churn
   * event to the wrong month if the row was written again for an unrelated
   * reason after the actual transition -- acceptable given there's no
   * history table, but worth revisiting if a `SubscriptionStatusHistory`
   * (or similar) table is ever added.
   */
  async getStats(monthParam?: string): Promise<AdminStatsDto> {
    const month = monthParam ?? currentBakuMonth(new Date());
    const { start, end } = bakuMonthRange(month);

    const [businesses, mrrSubscriptions, invoiceGroups, lockedThisMonth, disabledThisMonth] =
      await Promise.all([
        this.prisma.business.findMany({
          where: { isTestAccount: false },
          select: { status: true, subscription: { select: { plan: true } } },
        }),
        this.prisma.subscription.findMany({
          where: {
            status: { in: MRR_STATUSES },
            business: { isTestAccount: false },
          },
          select: { plan: true, discountPercent: true },
        }),
        this.prisma.invoice.groupBy({
          by: ['status'],
          where: {
            periodStart: { gte: start, lt: end },
            subscription: { business: { isTestAccount: false } },
          },
          _count: { _all: true },
        }),
        this.prisma.subscription.count({
          where: {
            status: SubscriptionStatus.LOCKED,
            updatedAt: { gte: start, lt: end },
            business: { isTestAccount: false },
          },
        }),
        this.prisma.business.count({
          where: {
            status: BusinessStatus.DISABLED,
            updatedAt: { gte: start, lt: end },
            isTestAccount: false,
          },
        }),
      ]);

    const businessesByStatus = zeroRecord(BUSINESS_STATUSES);
    const businessesByPlan = zeroRecord(PLANS);
    for (const business of businesses) {
      businessesByStatus[business.status] += 1;
      if (business.subscription) {
        businessesByPlan[business.subscription.plan] += 1;
      }
    }

    let mrr = new Prisma.Decimal(0);
    for (const sub of mrrSubscriptions) {
      mrr = mrr.add(invoiceAmount(sub.plan, sub.discountPercent, false));
    }

    const invoiceStatusBreakdown = zeroRecord(INVOICE_STATUSES);
    for (const group of invoiceGroups) {
      invoiceStatusBreakdown[group.status] = group._count._all;
    }

    return {
      month,
      businessesByStatus,
      businessesByPlan,
      mrr: mrr.toFixed(2),
      invoiceStatusBreakdown,
      churn: lockedThisMonth + disabledThisMonth,
    };
  }
}
