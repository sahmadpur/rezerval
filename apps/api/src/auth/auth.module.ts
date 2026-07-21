import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../core/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminAuthController } from './admin-auth.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleController } from './google.controller';
import { GoogleService } from './google.service';
import { RolesGuard } from './guards/roles.guard';
import { SessionGuard } from './guards/session.guard';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';

/**
 * Registration, login, sessions, password reset (Task 1.6), built on top of
 * `OtpService` (Task 1.5). `SessionGuard`/`RolesGuard` are exported so other
 * feature modules (e.g. `UsersModule`) can protect their own routes without
 * redeclaring them.
 *
 * `RedisModule` is `@Global()` so `REDIS_CLIENT` is available here without
 * an explicit import.
 */
@Module({
  imports: [PrismaModule, NotificationsModule, AuditModule],
  controllers: [AuthController, GoogleController, AdminAuthController],
  providers: [
    OtpService,
    SessionService,
    AuthService,
    GoogleService,
    SessionGuard,
    RolesGuard,
  ],
  exports: [OtpService, SessionService, SessionGuard, RolesGuard],
})
export class AuthModule {}
