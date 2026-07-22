import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import type { ListAuditQuery } from './admin-stats.schemas';

const PAGE_SIZE = 50;

export type AdminAuditListItem = {
  id: string;
  createdAt: string;
  actorId: string | null;
  /** Looked up separately -- `AuditLog.actorId` isn't a Prisma relation (see service doc). `null` if the actor has no id (system action) or the user row is gone. */
  actorEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
};

export type AdminAuditListResult = {
  items: AdminAuditListItem[];
  page: number;
  pageSize: number;
  total: number;
};

/**
 * Business logic behind `GET /admin/audit` (Task 5.3): a paginated,
 * filterable view over `AuditLog` (append-only trail written by
 * `AuditService.log()` across the app).
 *
 * `AuditLog.actorId` is a plain string column, not a Prisma relation to
 * `User` -- `AuditService`/`AuditLog` predate this task and intentionally
 * don't couple the audit trail to the user table's lifecycle (an audit row
 * should survive user deletion). So actor email lookup here is a second,
 * explicit query rather than a Prisma `include`.
 */
@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `action` filters by prefix (e.g. `"admin.invoice"` matches
   * `admin.invoice.mark_paid` and `admin.invoice.void`). `actor` matches
   * either the actor's raw user id (exact) or their email/fullName
   * (case-insensitive substring, resolved to a set of user ids first).
   */
  async list(query: ListAuditQuery): Promise<AdminAuditListResult> {
    const page = query.page ?? 1;
    const where: Prisma.AuditLogWhereInput = {};

    if (query.action) {
      where.action = { startsWith: query.action };
    }
    if (query.actor) {
      const matchingUsers = await this.prisma.user.findMany({
        where: {
          OR: [
            { email: { contains: query.actor, mode: 'insensitive' } },
            { fullName: { contains: query.actor, mode: 'insensitive' } },
          ],
        },
        select: { id: true },
      });
      const actorIds = matchingUsers.map((u) => u.id);
      where.actorId = { in: [...actorIds, query.actor] };
    }

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const actorIds = [
      ...new Set(rows.map((r) => r.actorId).filter((id): id is string => Boolean(id))),
    ];
    const actors =
      actorIds.length > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, email: true },
          })
        : [];
    const actorEmailById = new Map(actors.map((a) => [a.id, a.email]));

    return {
      items: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        actorId: row.actorId,
        actorEmail: row.actorId ? (actorEmailById.get(row.actorId) ?? null) : null,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        ip: row.ip,
      })),
      page,
      pageSize: PAGE_SIZE,
      total,
    };
  }
}
