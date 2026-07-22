import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from '../core/prisma.service';
import { CLOCK, SystemClock } from '../businesses/clock';
import {
  BOOKING_NOTIFICATIONS,
  BookingNotificationsService,
} from './booking-notifications.service';
import { MailerService } from './mailer.service';
import { REMINDERS_QUEUE, ReminderProcessor } from './reminder.processor';

/**
 * `CLOCK` is re-provided here (not imported from `BusinessesModule`) --
 * same convention as `bookings.module.ts`/`services.module.ts`: that
 * module doesn't export it, and isn't this task's file to change.
 */
@Module({
  imports: [PrismaModule, BullModule.registerQueue({ name: REMINDERS_QUEUE })],
  providers: [
    MailerService,
    ReminderProcessor,
    { provide: CLOCK, useClass: SystemClock },
    {
      provide: BOOKING_NOTIFICATIONS,
      useClass: BookingNotificationsService,
    },
  ],
  exports: [MailerService, BOOKING_NOTIFICATIONS],
})
export class NotificationsModule {}
