import { Module } from '@nestjs/common';
import { PrismaModule } from '../core/prisma.service';
import { AuditService } from './audit.service';

@Module({
  imports: [PrismaModule],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
