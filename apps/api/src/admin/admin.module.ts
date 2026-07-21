import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../core/prisma.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { DenyImpersonatedGuard } from './guards/deny-impersonated.guard';

/**
 * Admin user management + impersonation (Task 1.8). `AuthModule` supplies
 * `SessionGuard`/`RolesGuard`/`SessionService` (already exported from
 * there); this module only adds what's specific to `/admin/*`.
 */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule],
  controllers: [AdminUsersController],
  providers: [AdminUsersService, DenyImpersonatedGuard],
})
export class AdminModule {}
