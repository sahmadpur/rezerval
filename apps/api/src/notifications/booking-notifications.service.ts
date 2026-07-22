import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { BookingStatus, Locale } from '@prisma/client';
import { CLOCK, type Clock } from '../businesses/clock';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from './mailer.service';
import {
  bookingEmailInclude,
  buildBookingEmailParams,
  customerDisplayName,
  type BookingWithContext,
} from './booking-email-params.util';
import type { BookingOwnerEmailParams } from './templates/booking-request-owner';
import {
  REMINDERS_QUEUE,
  REMINDER_JOB_NAME,
  reminderJobId,
  type ReminderJobData,
} from './reminder.processor';

/**
 * Booking-lifecycle notification hook, called from `BookingsService` at the
 * points a real implementation needs (creation, every status transition
 * incl. cancel/reschedule). Task 3.3 owns the real implementation (email
 * confirmations/cancellations/reminders via `MailerService`) and swaps the
 * `BOOKING_NOTIFICATIONS` binding below for it; this task only wires the
 * call sites against this no-op so booking flows aren't blocked on 3.3.
 */
export interface BookingNotifications {
  onCreated(bookingId: string): Promise<void>;
  onStatusChange(
    bookingId: string,
    prev: BookingStatus,
    next: BookingStatus,
  ): Promise<void>;
}

/** DI token -- bind a real implementation to this in Task 3.3. */
export const BOOKING_NOTIFICATIONS = Symbol('BOOKING_NOTIFICATIONS');

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/**
 * Real `BookingNotifications` implementation (Task 3.3): emails a
 * confirmation to the customer (or a request to the owner, if the booking
 * needs manual confirmation), schedules a 24h-before reminder job, and
 * notifies the right party on cancellation -- see the module doc comment
 * on `reminder.processor.ts` and the task brief's contract table for the
 * exact rule set.
 *
 * Every send is deduped via the `Notification` log (`type` +
 * `relatedBookingId`, mirrors `DunningService.sendOnce`): calling
 * `onCreated`/`onStatusChange` twice for the same booking (a legitimate
 * possibility -- e.g. a retried request) must never double-email.
 *
 * Walk-in bookings (`customerId === null`) never get a customer-facing
 * email (there is no email to send to) and never get a reminder scheduled;
 * they also never go through the `PENDING` branch since `createWalkIn`
 * always creates them `CONFIRMED` (see `bookings.service.ts`).
 */
@Injectable()
export class BookingNotificationsService implements BookingNotifications {
  private readonly logger = new Logger(BookingNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    @InjectQueue(REMINDERS_QUEUE)
    private readonly remindersQueue: Queue<ReminderJobData>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onCreated(bookingId: string): Promise<void> {
    const booking = await this.loadBooking(bookingId);
    if (booking.status === 'CONFIRMED') {
      await this.handleConfirmed(booking);
    } else if (booking.status === 'PENDING') {
      await this.notifyOwnerPending(booking);
    }
  }

  async onStatusChange(
    bookingId: string,
    prev: BookingStatus,
    next: BookingStatus,
  ): Promise<void> {
    const booking = await this.loadBooking(bookingId);

    if (next === 'CONFIRMED' && prev === 'PENDING') {
      await this.handleConfirmed(booking);
      return;
    }
    if (next === 'CANCELLED_BY_CUSTOMER') {
      await this.removeReminderJob(bookingId);
      await this.notifyOwnerCancelled(booking);
      return;
    }
    if (next === 'CANCELLED_BY_BUSINESS') {
      await this.removeReminderJob(bookingId);
      await this.notifyCustomerCancelled(booking);
    }
  }

  // --- Confirmed: confirmation email + reminder scheduling ----------------

  private async handleConfirmed(booking: BookingWithContext): Promise<void> {
    if (!booking.customer) {
      return; // walk-in: no email address to send to, nothing to remind
    }
    const locale = booking.customer.preferredLanguage;
    await this.sendOnce(
      booking.id,
      'booking_confirmed',
      booking.customer.email,
      locale,
      buildBookingEmailParams(booking, locale),
    );
    await this.scheduleReminder(booking);
  }

  /**
   * Failure-isolated the same way `sendOnce` is: a transient Redis/BullMQ
   * error here must never propagate out of `onCreated`/`onStatusChange`
   * into `BookingsService` and fail the booking mutation that triggered
   * it -- the confirmation email (already sent above) and the booking
   * itself must stand regardless of whether the reminder got scheduled.
   * Logged, not rethrown; worst case is a booking with no reminder job,
   * not a booking flow that 500s on a Redis hiccup.
   */
  private async scheduleReminder(booking: BookingWithContext): Promise<void> {
    const remindAt = new Date(
      booking.startsAt.getTime() - TWENTY_FOUR_HOURS_MS,
    );
    const delay = remindAt.getTime() - this.clock.now().getTime();
    if (delay <= 0) {
      // Booking starts less than 24h from now -- nothing to schedule.
      return;
    }
    try {
      await this.remindersQueue.add(
        REMINDER_JOB_NAME,
        { bookingId: booking.id },
        { jobId: reminderJobId(booking.id), delay },
      );
    } catch (error) {
      this.logger.error(
        `Failed to schedule reminder for booking ${booking.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /** Same failure-isolation as `scheduleReminder`: a cancellation must
   * still record its status change and notify the other party even if
   * Redis is unreachable when we try to remove the now-stale reminder
   * job -- worst case is an orphaned job the processor's own CONFIRMED
   * re-check (`ReminderProcessor.process`) will no-op on at fire time. */
  private async removeReminderJob(bookingId: string): Promise<void> {
    try {
      await this.remindersQueue.remove(reminderJobId(bookingId));
    } catch (error) {
      this.logger.error(
        `Failed to remove reminder job for booking ${bookingId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  // --- Pending: owner confirmation request ---------------------------------

  private async notifyOwnerPending(booking: BookingWithContext): Promise<void> {
    const owner = booking.business.owner;
    const locale = owner.preferredLanguage;
    await this.sendOnce(
      booking.id,
      'booking_request_owner',
      owner.email,
      locale,
      this.ownerParams(booking, locale),
    );
  }

  // --- Cancellations --------------------------------------------------------

  private async notifyOwnerCancelled(
    booking: BookingWithContext,
  ): Promise<void> {
    const owner = booking.business.owner;
    const locale = owner.preferredLanguage;
    await this.sendOnce(
      booking.id,
      'booking_cancelled_business',
      owner.email,
      locale,
      this.ownerParams(booking, locale),
    );
  }

  private async notifyCustomerCancelled(
    booking: BookingWithContext,
  ): Promise<void> {
    if (!booking.customer) {
      return; // walk-in: no email address to send to
    }
    const locale = booking.customer.preferredLanguage;
    await this.sendOnce(
      booking.id,
      'booking_cancelled_customer',
      booking.customer.email,
      locale,
      buildBookingEmailParams(booking, locale),
    );
  }

  // --- Shared helpers ---------------------------------------------------------

  private ownerParams(
    booking: BookingWithContext,
    locale: Locale,
  ): BookingOwnerEmailParams {
    return {
      ...buildBookingEmailParams(booking, locale),
      customerName: customerDisplayName(booking),
    };
  }

  private async loadBooking(bookingId: string): Promise<BookingWithContext> {
    return this.prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: bookingEmailInclude,
    });
  }

  /**
   * Sends `type` to `to` unless a `Notification` with the same `type` +
   * `relatedBookingId` already exists -- same check-then-act dedupe pattern
   * as `DunningService.sendOnce`. Swallows (logs, doesn't rethrow) mailer
   * failures for the same reason `DunningService` does: a bad address or
   * transient SMTP outage must never propagate back into `BookingsService`
   * and fail the booking mutation that triggered it.
   */
  private async sendOnce(
    bookingId: string,
    type: string,
    to: string,
    locale: Locale,
    params: Record<string, unknown>,
  ): Promise<void> {
    const existing = await this.prisma.notification.findFirst({
      where: { type, relatedBookingId: bookingId },
    });
    if (existing) {
      return;
    }

    try {
      await this.mailer.send(to, type, locale, params, { bookingId });
    } catch (error) {
      this.logger.error(
        `${type} email failed for booking ${bookingId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}

@Injectable()
export class NoopBookingNotificationsService implements BookingNotifications {
  private readonly logger = new Logger(NoopBookingNotificationsService.name);

  async onCreated(bookingId: string): Promise<void> {
    await Promise.resolve();
    this.logger.debug(`booking.created (notifications no-op): ${bookingId}`);
  }

  async onStatusChange(
    bookingId: string,
    prev: BookingStatus,
    next: BookingStatus,
  ): Promise<void> {
    await Promise.resolve();
    this.logger.debug(
      `booking.status_change (notifications no-op): ${bookingId} ${prev} -> ${next}`,
    );
  }
}
