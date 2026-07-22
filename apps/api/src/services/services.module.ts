import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { OwnerGuard } from '../businesses/guards/owner.guard';
import { PrismaModule } from '../core/prisma.service';
import { ServicesController } from './services.controller';
import { ServicesService } from './services.service';
import { WorkingHoursController } from './working-hours.controller';
import { WorkingHoursService } from './working-hours.service';

/**
 * Owns `/services` CRUD and `PUT /working-hours` (Task 2.2). `OwnerGuard`
 * is declared in `businesses/guards` (Task 2.1) -- it depends only on
 * `PrismaService`, so it's re-provided here as its own instance rather than
 * importing `BusinessesModule` (which doesn't export it and isn't this
 * task's file to change).
 */
@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [ServicesController, WorkingHoursController],
  providers: [ServicesService, WorkingHoursService, OwnerGuard],
})
export class ServicesModule {}
