import { Injectable } from '@nestjs/common';
import { PrismaService } from '../core/prisma.service';

export type AuditLogEntry = {
  actorId?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: object;
  ip?: string;
};

/**
 * Append-only audit trail. Every privileged/sensitive action in the app
 * (auth, admin actions, business/booking mutations, ...) should call
 * `log()` with a stable `action` string (e.g. `"auth.login"`,
 * `"admin.invoice.mark_paid"`).
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditLogEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: entry.metadata,
        ip: entry.ip,
      },
    });
  }
}
