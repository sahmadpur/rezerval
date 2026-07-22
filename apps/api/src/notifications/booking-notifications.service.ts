import { Injectable, Logger } from '@nestjs/common';
import type { BookingStatus } from '@prisma/client';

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
