import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../core/prisma.service';
import {
  BusinessesController,
  PublicBusinessesController,
} from './businesses.controller';
import { BusinessesService } from './businesses.service';
import { CLOCK, SystemClock } from './clock';
import { OwnerGuard } from './guards/owner.guard';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [BusinessesController, PublicBusinessesController],
  providers: [
    BusinessesService,
    OwnerGuard,
    { provide: CLOCK, useClass: SystemClock },
  ],
})
export class BusinessesModule {}
