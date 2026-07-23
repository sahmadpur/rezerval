import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CLOCK, SystemClock } from '../businesses/clock';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { PrismaModule } from '../core/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AvailabilityService } from '../scheduling/availability.service';
import {
  BookingsController,
  BusinessBookingsController,
  OwnerBookingStatusController,
  PublicSlotsController,
  PublicStatsController,
} from './bookings.controller';
import { BookingsService } from './bookings.service';
import { PublicStatsService } from './public-stats.service';

/**
 * Owns `/bookings`, `/business/bookings`, and the public slots endpoint
 * (Task 3.2). `OwnerGuard` and `CLOCK` are re-provided here rather than
 * importing `BusinessesModule` (same convention as `services.module.ts` /
 * `staff.module.ts`: that module doesn't export either, and isn't this
 * task's file to change).
 */
@Module({
  imports: [PrismaModule, AuthModule, AuditModule, NotificationsModule],
  controllers: [
    PublicSlotsController,
    PublicStatsController,
    BookingsController,
    OwnerBookingStatusController,
    BusinessBookingsController,
  ],
  providers: [
    BookingsService,
    PublicStatsService,
    AvailabilityService,
    OwnerGuard,
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class BookingsModule {}
