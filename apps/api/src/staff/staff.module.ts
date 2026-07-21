import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { PrismaModule } from '../core/prisma.service';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

/**
 * Owns `/staff` CRUD (Task 2.2). `OwnerGuard` is re-provided here (see
 * `services.module.ts` for the same note) rather than importing
 * `BusinessesModule`, which doesn't export it.
 */
@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [StaffController],
  providers: [StaffService, OwnerGuard],
})
export class StaffModule {}
