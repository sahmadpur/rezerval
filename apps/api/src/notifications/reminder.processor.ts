import { Injectable, Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from './mailer.service';
import {
  bookingEmailInclude,
  buildBookingEmailParams,
} from './booking-email-params.util';

/** BullMQ queue name for booking reminder jobs. */
export const REMINDERS_QUEUE = 'reminders';
/** Job name used for every reminder job on the `reminders` queue. */
export const REMINDER_JOB_NAME = 'send-reminder';
/** Notification-log dedupe key (and BullMQ Notification.type) for the
 * reminder email itself. */
export const BOOKING_REMINDER_TYPE = 'booking_reminder';

export type ReminderJobData = { bookingId: string };

/**
 * Stable, replaceable BullMQ job id for a booking's 24h reminder -- stable
 * so `BookingNotificationsService` can look the job up again to cancel it
 * (cancellation/reschedule), replaceable in the sense that re-adding a job
 * under this same id (e.g. a duplicate `onCreated` call) is a no-op against
 * an already-scheduled job rather than creating a second one.
 *
 * Three colon-separated segments, not the brief's literal `reminder:<id>`
 * (two segments): BullMQ's `Job.validateOptions` rejects a custom id
 * containing `:` unless it splits into exactly 3 parts (a compatibility
 * carve-out for legacy repeatable-job ids, see `bullmq`'s `job.js`) --
 * `reminder:<bookingId>` (2 parts) throws `Custom Id cannot contain :` at
 * `queue.add()` time. `reminder:<bookingId>:job` keeps the same
 * stable/derived/human-readable intent while satisfying that constraint.
 */
export function reminderJobId(bookingId: string): string {
  return `reminder:${bookingId}:job`;
}

/**
 * Fires ~24h before a booking's start time (scheduled by
 * `BookingNotificationsService.scheduleReminder`) and emails the customer a
 * reminder in their preferred language.
 *
 * Re-checks the booking is still `CONFIRMED` at fire time: the scheduling
 * side removes this job on cancellation, but that removal and this
 * processor firing can still race (e.g. a job already picked up by a
 * worker when the cancellation happens), so this is the authoritative,
 * final guard against reminding someone about a booking that no longer
 * exists. Also dedupes via the `Notification` log like every other booking
 * email, so a redelivered/retried job never double-sends.
 */
@Injectable()
@Processor(REMINDERS_QUEUE)
export class ReminderProcessor extends WorkerHost {
  private readonly logger = new Logger(ReminderProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
  ) {
    super();
  }

  async process(job: Job<ReminderJobData>): Promise<void> {
    const { bookingId } = job.data;
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: bookingEmailInclude,
    });

    if (!booking || booking.status !== 'CONFIRMED' || !booking.customer) {
      this.logger.debug(
        `Skipping reminder for booking ${bookingId}: not a still-CONFIRMED, customer-owned booking`,
      );
      return;
    }

    const existing = await this.prisma.notification.findFirst({
      where: { type: BOOKING_REMINDER_TYPE, relatedBookingId: booking.id },
    });
    if (existing) {
      return;
    }

    const locale = booking.customer.preferredLanguage;
    await this.mailer.send(
      booking.customer.email,
      BOOKING_REMINDER_TYPE,
      locale,
      buildBookingEmailParams(booking, locale),
      { bookingId: booking.id },
    );
  }
}
