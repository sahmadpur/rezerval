import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { BookingsModule } from './bookings/bookings.module';
import { BusinessesModule } from './businesses/businesses.module';
import { ConfigModule } from './core/config';
import { PrismaModule } from './core/prisma.service';
import { RedisModule } from './core/redis.module';
import { HealthController } from './health/health.controller';
import { NotificationsModule } from './notifications/notifications.module';
import { ReportsModule } from './reports/reports.module';
import { ServicesModule } from './services/services.module';
import { StaffModule } from './staff/staff.module';
import { PaymentsModule } from './payments/payments.module';
import { UsersModule } from './users/users.module';
import { isTestSupportEnabled } from './test-support/is-test-support-enabled.util';
import { TestSupportModule } from './test-support/test-support.module';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    AdminModule,
    BillingModule,
    BusinessesModule,
    ServicesModule,
    StaffModule,
    PaymentsModule,
    BookingsModule,
    ReportsModule,
    // Test-only `/api/v1/test/*` surface (OTP/mail inspection, billing
    // time-travel) -- mounted only under NODE_ENV=test or
    // ENABLE_TEST_SUPPORT=1, absent (routes 404) otherwise. See
    // `test-support/is-test-support-enabled.util.ts`.
    ...(isTestSupportEnabled() ? [TestSupportModule] : []),
  ],
  controllers: [HealthController],
  providers: [],
})
export class AppModule {}
