import { Injectable, Logger } from '@nestjs/common';
import type { Invoice, Locale } from '@prisma/client';
import {
  BusinessStatus,
  InvoiceStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { ageInBakuDays } from './dunning-math';
import { formatDdMmYyyyBaku } from './templates/invoice.html';

/** Day (invoice age, Asia/Baku calendar days since issuance) each dunning step first fires. */
const WARNING_1_DAY = 1;
const WARNING_4_DAY = 4;
const LOCKOUT_DAY = 7;

type InvoiceWithContext = Invoice & {
  subscription: {
    id: string;
    status: SubscriptionStatus;
    business: {
      id: string;
      status: BusinessStatus;
      owner: { email: string; preferredLanguage: Locale };
    };
  };
};

/**
 * The dunning state machine: as an UNPAID invoice ages (Asia/Baku calendar
 * days since `issuedAt`), escalates from a grace-period warning to an
 * account lockout. Invoked by `InvoicingProcessor` right after
 * `InvoicingService.runDaily` in the same daily cron run (see
 * `billing.module.ts`), and directly callable with an explicit `now` for
 * tests.
 *
 * Thresholds (age in whole Baku calendar days since `issuedAt`; the
 * issuance day itself is age 0):
 *  - age >= 1: subscription -> GRACE (only if currently TRIAL/ACTIVE --
 *    never "promotes" an already-LOCKED subscription back up), and the
 *    `payment_warning_1` email goes out.
 *  - age >= 4: `payment_warning_4` email.
 *  - age >= 7: invoice -> OVERDUE, subscription -> LOCKED, business ->
 *    READ_ONLY, `account_locked` email.
 *
 * Each threshold is checked independently (not `else if`), and with `>=`
 * rather than `===`: if a daily run is ever missed (downtime), the next run
 * still catches every threshold the invoice has now crossed, rather than
 * silently skipping straight to a later one. In the normal day-by-day cron
 * cadence this is indistinguishable from checking exact days.
 *
 * Every email is deduped via the `Notification` log (`type` +
 * `relatedInvoiceId`): `runDaily` queries UNPAID invoices only, so once an
 * invoice flips to OVERDUE (day 7) it stops being considered by any later
 * run at all -- that's what makes "already-LOCKED stays locked, no
 * re-emailing" true for free, not a separate guard. The `payment_warning_1`
 * GRACE transition still uses its own status-guarded `updateMany` (mirrors
 * the check-and-act pattern in `AdminBillingService`) as defense-in-depth
 * against two concurrent runs racing the same invoice.
 */
@Injectable()
export class DunningService {
  private readonly logger = new Logger(DunningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
  ) {}

  async runDaily(now: Date): Promise<void> {
    const invoices = await this.prisma.invoice.findMany({
      where: { status: InvoiceStatus.UNPAID },
      include: {
        subscription: {
          include: { business: { include: { owner: true } } },
        },
      },
    });

    for (const invoice of invoices as InvoiceWithContext[]) {
      const age = ageInBakuDays(invoice.issuedAt, now);
      if (age < WARNING_1_DAY) continue; // issuance day itself: nothing yet

      try {
        await this.processInvoice(invoice, age);
      } catch (error) {
        // One invoice's failure (a bad email address, a transient SMTP
        // hiccup) must never abort the sweep for every other subscription.
        this.logger.error(
          `Dunning step failed for invoice ${invoice.id} (age ${age}d): ${
            error instanceof Error ? error.message : String(error)
          }`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
  }

  private async processInvoice(
    invoice: InvoiceWithContext,
    age: number,
  ): Promise<void> {
    const subscription = invoice.subscription;
    const business = subscription.business;
    const owner = business.owner;
    const amount = `${invoice.amountAzn.toFixed(2)} AZN`;
    const dueDate = invoice.dueAt ? formatDdMmYyyyBaku(invoice.dueAt) : '';

    if (age >= WARNING_1_DAY) {
      // Status-guarded: only lapses a still-current subscription into
      // GRACE. Never "promotes" a subscription an admin/other flow already
      // moved past (e.g. LOCKED) back up to GRACE.
      await this.prisma.subscription.updateMany({
        where: {
          id: subscription.id,
          status: {
            in: [SubscriptionStatus.TRIAL, SubscriptionStatus.ACTIVE],
          },
        },
        data: { status: SubscriptionStatus.GRACE },
      });

      await this.sendOnce(invoice.id, 'payment_warning_1', owner, {
        invoiceNumber: invoice.number,
        amount,
        dueDate,
        daysRemaining: Math.max(0, LOCKOUT_DAY - age),
        day: 1,
      });
    }

    if (age >= WARNING_4_DAY) {
      await this.sendOnce(invoice.id, 'payment_warning_4', owner, {
        invoiceNumber: invoice.number,
        amount,
        dueDate,
        daysRemaining: Math.max(0, LOCKOUT_DAY - age),
        day: 4,
      });
    }

    if (age >= LOCKOUT_DAY) {
      // Check-and-act: only the run that actually wins the UNPAID ->
      // OVERDUE flip cascades the lock -- defense against two concurrent
      // sweeps double-applying the subscription/business transition.
      const transitioned = await this.prisma.invoice.updateMany({
        where: { id: invoice.id, status: InvoiceStatus.UNPAID },
        data: { status: InvoiceStatus.OVERDUE },
      });
      if (transitioned.count > 0) {
        await this.prisma.subscription.update({
          where: { id: subscription.id },
          data: { status: SubscriptionStatus.LOCKED },
        });
        await this.prisma.business.update({
          where: { id: business.id },
          data: { status: BusinessStatus.READ_ONLY },
        });
      }

      await this.sendOnce(invoice.id, 'account_locked', owner, {
        invoiceNumber: invoice.number,
        amount,
        dueDate,
      });
    }
  }

  /**
   * Sends `type` to `owner` unless a `Notification` with the same `type` +
   * `relatedInvoiceId` already exists -- the dedupe key the whole dunning
   * flow relies on to be safe against reruns for the same day (or, for
   * `account_locked`, would-be re-triggers on a later day, though the
   * UNPAID-only query above already makes that unreachable in practice).
   *
   * Check-then-act, not atomic: acceptable here because `runDaily` is a
   * single BullMQ repeatable job (one worker processes it at a time in
   * practice) and every call site in this file already awaits each
   * invoice's processing sequentially -- there is no unique DB constraint
   * backing this the way `InvoicingService` backs invoice creation with
   * `(subscriptionId, periodStart)`. A genuine concurrent-runDaily race
   * could in theory double-send; out of scope for this task.
   *
   * Swallows (logs, doesn't rethrow) any `mailer.send` failure -- mirrors
   * `BillingReactivationService.sendReactivatedEmailOnce`'s pattern. This
   * is load-bearing, not just tidiness: `processInvoice` calls this from
   * *inside* the age>=1 and age>=4 blocks, before the age>=7 block runs.
   * If a bad address or SMTP outage made `mailer.send` throw here
   * uncaught, that throw would propagate out of `processInvoice` (the
   * try/catch around it in `runDaily` is per-*invoice*, not per-step) and
   * skip the OVERDUE/LOCKED/READ_ONLY transition entirely for that pass --
   * an account whose owner email has been failing since day 1 would never
   * actually lock. State transitions must never be gated behind email
   * delivery succeeding.
   */
  private async sendOnce(
    invoiceId: string,
    type: string,
    owner: { email: string; preferredLanguage: Locale },
    params: Record<string, unknown>,
  ): Promise<void> {
    const existing = await this.prisma.notification.findFirst({
      where: { type, relatedInvoiceId: invoiceId },
    });
    if (existing) return;

    try {
      await this.mailer.send(
        owner.email,
        type,
        owner.preferredLanguage,
        params,
        { invoiceId },
      );
    } catch (error) {
      this.logger.error(
        `${type} email failed for invoice ${invoiceId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
