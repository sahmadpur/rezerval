import { Module } from '@nestjs/common';
import { PrismaModule } from '../core/prisma.service';
import {
  BOOKING_NOTIFICATIONS,
  NoopBookingNotificationsService,
} from './booking-notifications.service';
import { MailerService } from './mailer.service';

@Module({
  imports: [PrismaModule],
  providers: [
    MailerService,
    {
      provide: BOOKING_NOTIFICATIONS,
      useClass: NoopBookingNotificationsService,
    },
  ],
  exports: [MailerService, BOOKING_NOTIFICATIONS],
})
export class NotificationsModule {}
