import { Inject, Injectable, Logger } from '@nestjs/common';
import { addDays } from 'date-fns';
import { Prisma, Subscription, SubscriptionStatus } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import {
  bakuDateOf,
  BakuDate,
  billingDateForMonth,
  invoiceAmount,
  isBillingDay,
  nextInvoiceNumber,
} from './billing-math';

/**
 * Runs the daily billing sweep: for every subscription whose billing
 * anchor day matches "today" (Asia/Baku), issues its monthly invoice.
 *
 * Invoked by `InvoicingProcessor` on a BullMQ cron (see
 * `billing.module.ts`), and directly callable (tests, an eventual admin
 * "run now" action) with an explicit `now` -- all date/time reasoning
 * flows through the injected clock, nothing reads `Date.now()` itself.
 *
 * Money-critical invariants:
 *  - Every amount is computed via `billing-math.ts` using `Prisma.Decimal`
 *    -- never floating point.
 *  - Invoice creation is idempotent per `(subscriptionId, periodStart)`:
 *    safe to call `runDaily` more than once for the same calendar day.
 *    Guarded twice -- a pre-check (cheap, avoids burning a sequence
 *    number in the common case) and a catch on the unique-constraint
 *    violation (Postgres P2002) for the race between two concurrent runs.
 */
@Injectable()
export class InvoicingService {
  private readonly logger = new Logger(InvoicingService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {}

  async runDaily(now: Date): Promise<{ created: number }> {
    const todayBaku = bakuDateOf(now);
    // Explicit allow-list, not "every subscription": debt keeps accruing
    // through GRACE and LOCKED (Task 4.4's dunning state machine) -- the
    // spec is "billing continues until reactivation or an admin disables
    // the account", and an UNPAID/OVERDUE invoice trail is exactly how that
    // debt gets documented. TRIAL/ACTIVE are the unremarkable steady
    // states. There is deliberately no catch-all here: a future
    // `CANCELLED` status (not yet in the `SubscriptionStatus` enum) must
    // NOT silently start being billed the moment it's added -- whoever
    // introduces it has to come back to this line and decide.
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        status: {
          in: [
            SubscriptionStatus.TRIAL,
            SubscriptionStatus.ACTIVE,
            SubscriptionStatus.GRACE,
            SubscriptionStatus.LOCKED,
          ],
        },
      },
    });

    let created = 0;
    for (const subscription of subscriptions) {
      if (!isBillingDay(subscription.billingAnchorDay, todayBaku)) continue;

      const didCreate = await this.processSubscription(
        subscription,
        now,
        todayBaku,
      );
      if (didCreate) created += 1;
    }

    return { created };
  }

  /**
   * Hook for downstream side effects after a new invoice commits (email,
   * PDF generation -- Task 4.2). Intentionally a no-op here; called
   * outside the DB transaction so a failure here can never roll back the
   * invoice itself.
   */
  protected onInvoiceCreated(invoiceId: string): Promise<void> {
    void invoiceId;
    return Promise.resolve();
  }

  private async processSubscription(
    subscription: Subscription,
    now: Date,
    todayBaku: BakuDate,
  ): Promise<boolean> {
    const periodStart = billingDateForMonth(
      todayBaku.d,
      todayBaku.y,
      todayBaku.m - 1,
    );
    const periodEnd = this.nextPeriodEnd(
      subscription.billingAnchorDay,
      todayBaku,
    );

    // Cheap idempotency pre-check: avoids burning a sequence number (and a
    // transaction) on a day this subscription has already been billed for.
    const existing = await this.prisma.invoice.findUnique({
      where: {
        subscriptionId_periodStart: {
          subscriptionId: subscription.id,
          periodStart,
        },
      },
    });
    if (existing) return false;

    const effectivePlan = subscription.pendingPlan ?? subscription.plan;
    const inTrial = periodStart.getTime() < subscription.trialEndsAt.getTime();
    const amount = invoiceAmount(
      effectivePlan,
      subscription.discountPercent,
      inTrial,
    );
    const status = inTrial ? 'FREE_PERIOD' : 'UNPAID';
    const dueAt = inTrial ? null : addDays(now, 7);
    const year = todayBaku.y;

    let createdInvoiceId: string | null = null;
    try {
      createdInvoiceId = await this.prisma.$transaction(async (tx) => {
        await this.ensureInvoiceSequence(tx, year);
        const seq = await this.nextInvoiceSeq(tx, year);
        const number = nextInvoiceNumber(year, seq);

        const invoice = await tx.invoice.create({
          data: {
            number,
            subscriptionId: subscription.id,
            periodStart,
            periodEnd,
            plan: effectivePlan,
            amountAzn: amount,
            vatPercent: this.config.VAT_PERCENT,
            status,
            issuedAt: now,
            dueAt,
          },
        });

        const newStatus =
          subscription.status === SubscriptionStatus.TRIAL && !inTrial
            ? SubscriptionStatus.ACTIVE
            : subscription.status;

        await tx.subscription.update({
          where: { id: subscription.id },
          data: {
            plan: effectivePlan,
            pendingPlan: null,
            status: newStatus,
            currentPeriodEnd: periodEnd,
          },
        });

        return invoice.id;
      });
    } catch (error) {
      if (this.isDuplicateInvoiceError(error)) {
        this.logger.warn(
          `Skipped duplicate invoice for subscription ${subscription.id} / period ${periodStart.toISOString()} (race with a concurrent run)`,
        );
        return false;
      }
      throw error;
    }

    await this.onInvoiceCreated(createdInvoiceId);
    return true;
  }

  /** The next billing date after `todayBaku`, per the subscription's own anchor day. */
  private nextPeriodEnd(anchorDay: number, todayBaku: BakuDate): Date {
    let nextMonthIdx0 = todayBaku.m - 1 + 1; // todayBaku.m is 1-indexed
    let nextYear = todayBaku.y;
    if (nextMonthIdx0 > 11) {
      nextMonthIdx0 = 0;
      nextYear += 1;
    }
    return billingDateForMonth(anchorDay, nextYear, nextMonthIdx0);
  }

  /**
   * Postgres sequences (unlike table rows) are not rolled back by an
   * aborted transaction -- `nextval()` inside `ensureInvoiceSequence` +
   * `nextInvoiceSeq` may occasionally burn a number on a genuine
   * duplicate race, which is fine (invoice numbering is allowed gaps;
   * it must never repeat or go backwards).
   */
  private async ensureInvoiceSequence(
    tx: Prisma.TransactionClient,
    year: number,
  ): Promise<void> {
    this.assertSafeYear(year);
    await tx.$executeRawUnsafe(
      `CREATE SEQUENCE IF NOT EXISTS invoice_seq_${year}`,
    );
  }

  private async nextInvoiceSeq(
    tx: Prisma.TransactionClient,
    year: number,
  ): Promise<number> {
    this.assertSafeYear(year);
    const rows = await tx.$queryRawUnsafe<{ nextval: bigint }[]>(
      `SELECT nextval('invoice_seq_${year}') AS nextval`,
    );
    return Number(rows[0].nextval);
  }

  /**
   * `year` always originates from `bakuDateOf()` (a real calendar year),
   * never from unsanitized external input -- but since it's interpolated
   * directly into raw DDL/SQL as an identifier, this guard makes that
   * safety invariant explicit and fails loudly if it's ever violated.
   */
  private assertSafeYear(year: number): void {
    if (!Number.isInteger(year) || year < 1000 || year > 9999) {
      throw new Error(
        `InvoicingService: refusing to use unsafe sequence year ${String(year)}`,
      );
    }
  }

  private isDuplicateInvoiceError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}
