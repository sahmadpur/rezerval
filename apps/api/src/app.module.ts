import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BusinessesModule } from './businesses/businesses.module';
import { ConfigModule } from './core/config';
import { PrismaModule } from './core/prisma.service';
import { RedisModule } from './core/redis.module';
import { HealthController } from './health/health.controller';
import { NotificationsModule } from './notifications/notifications.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    BusinessesModule,
  ],
  controllers: [HealthController],
  providers: [],
})
export class AppModule {}
