import { Module } from '@nestjs/common';
import { PrismaModule } from '../core/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { OtpService } from './otp.service';

/**
 * Auth module shell. Currently exposes `OtpService` (Task 1.5); later
 * tasks (registration, login, sessions, ...) grow this module.
 *
 * `RedisModule` is `@Global()` so `REDIS_CLIENT` is available here without
 * an explicit import.
 */
@Module({
  imports: [PrismaModule, NotificationsModule],
  providers: [OtpService],
  exports: [OtpService],
})
export class AuthModule {}
