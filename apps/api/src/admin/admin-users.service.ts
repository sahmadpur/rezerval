import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { Role, type User } from '@prisma/client';
import type { SessionUser } from '@rezerval/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import { SessionService } from '../auth/session.service';
import { toSessionUser } from '../auth/session-user.mapper';
import { normalizeEmail } from '../auth/util/normalize-email';
import type {
  CreateAdminUserRequest,
  ListAdminUsersQuery,
  UpdateAdminUserRequest,
} from './admin-users.schemas';

const PAGE_SIZE = 20;

/** Admin-facing user shape: `SessionUser` plus fields only an admin needs. */
export type AdminUserDto = SessionUser & {
  phone: string | null;
  isDisabled: boolean;
  createdAt: string;
};

export type ListAdminUsersResult = {
  items: AdminUserDto[];
  page: number;
  pageSize: number;
  total: number;
};

export type StartImpersonationResult = {
  user: SessionUser;
  impersonatedBy: string;
  token: string;
  expiresAt: Date;
};

export type ExitImpersonationResult = {
  user: SessionUser;
  token: string;
  expiresAt: Date;
};

function toAdminUserDto(user: User): AdminUserDto {
  return {
    ...toSessionUser(user),
    phone: user.phone,
    isDisabled: user.isDisabled,
    createdAt: user.createdAt.toISOString(),
  };
}

function userNotFoundError(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    error: 'Not Found',
    message: 'User not found',
  });
}

/**
 * Business logic behind `/admin/users` and `/admin/impersonate/*`
 * (Task 1.8). `AdminUsersController` is a thin HTTP adapter over this.
 */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Creates a user with any role set, including `ADMIN` -- this is the only
   * path in the app that can produce an `ADMIN` account. `password` is
   * optional: omitting it leaves `passwordHash` null, so the created user
   * must sign in via OTP login instead of a password.
   */
  async createUser(
    dto: CreateAdminUserRequest,
    actorId: string,
    ip: string,
  ): Promise<{ user: AdminUserDto }> {
    const email = normalizeEmail(dto.email);

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Email is already registered',
      });
    }

    const passwordHash = dto.password
      ? ((await argon2.hash(dto.password, { type: argon2.argon2id })) as string)
      : undefined;

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName,
        roles: dto.roles,
        phone: dto.phone,
        preferredLanguage: dto.preferredLanguage,
        profileComplete: true,
      },
    });

    await this.audit.log({
      actorId,
      action: 'admin.user.create',
      targetType: 'User',
      targetId: user.id,
      metadata: { roles: dto.roles },
      ip,
    });

    return { user: toAdminUserDto(user) };
  }

  /**
   * Edits fullName/phone/roles/preferredLanguage and/or disables/enables a
   * user. A transition to `isDisabled: true` also revokes every active
   * session for that user (Task 1.8: "disabling deletes the user's active
   * sessions") and is audited as `admin.user.disable` instead of the
   * generic `admin.user.update`.
   */
  async updateUser(
    id: string,
    dto: UpdateAdminUserRequest,
    actorId: string,
    ip: string,
  ): Promise<{ user: AdminUserDto }> {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw userNotFoundError();
    }

    const isDisablingNow = dto.isDisabled === true && !existing.isDisabled;

    // The update itself is lazy (a `PrismaPromise`, not executed yet) --
    // building it here lets both branches below share the exact same query.
    const updateUser = this.prisma.user.update({
      where: { id },
      data: {
        fullName: dto.fullName,
        phone: dto.phone,
        roles: dto.roles,
        preferredLanguage: dto.preferredLanguage,
        isDisabled: dto.isDisabled,
      },
    });

    let user: User;
    if (isDisablingNow) {
      // Must be atomic with the update: a crash between "user disabled" and
      // "sessions revoked" would leave a disabled user with live sessions.
      // This is the same delete `SessionService.revokeAllForUser(id)` runs
      // (`session.deleteMany({ where: { userId } })`) -- inlined here
      // because a batch `$transaction` needs both queries as plain
      // `PrismaPromise`s, and `SessionService` doesn't expose one.
      const [updatedUser] = await this.prisma.$transaction([
        updateUser,
        this.prisma.session.deleteMany({ where: { userId: id } }),
      ]);
      user = updatedUser;
    } else {
      user = await updateUser;
    }

    // Best-effort, and deliberately outside the transaction: the disable +
    // session revocation above is the state that must be atomic; the audit
    // trail is a record of what happened, written only after it did.
    await this.audit.log({
      actorId,
      action: isDisablingNow ? 'admin.user.disable' : 'admin.user.update',
      targetType: 'User',
      targetId: id,
      metadata: dto,
      ip,
    });

    return { user: toAdminUserDto(user) };
  }

  /**
   * Paginated user listing (20/page). `query` matches `email`/`fullName`
   * substring, case-insensitive; `role` filters to users holding that role.
   */
  async listUsers(query: ListAdminUsersQuery): Promise<ListAdminUsersResult> {
    const where = {
      ...(query.role ? { roles: { has: query.role } } : {}),
      ...(query.query
        ? {
            OR: [
              {
                email: { contains: query.query, mode: 'insensitive' as const },
              },
              {
                fullName: {
                  contains: query.query,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };

    const page = query.page ?? 1;
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: rows.map(toAdminUserDto),
      page,
      pageSize: PAGE_SIZE,
      total,
    };
  }

  /**
   * Issues a brand-new session for `userId` tagged with
   * `impersonatedByAdminId = admin.id`. The admin's own session row is left
   * untouched -- only the returned token is meant to replace the caller's
   * cookie. Refuses to impersonate another `ADMIN` (403).
   */
  async impersonate(
    userId: string,
    admin: SessionUser,
    ip: string,
  ): Promise<StartImpersonationResult> {
    const target = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!target) {
      throw userNotFoundError();
    }
    if (target.roles.includes(Role.ADMIN)) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Cannot impersonate an admin',
      });
    }

    const { token, expiresAt } = await this.sessions.issue(
      target.id,
      false,
      admin.id,
    );

    await this.audit.log({
      actorId: admin.id,
      action: 'admin.impersonate.start',
      targetType: 'User',
      targetId: target.id,
      ip,
    });

    return {
      user: toSessionUser(target),
      impersonatedBy: admin.id,
      token,
      expiresAt,
    };
  }

  /**
   * Ends impersonation: revokes the current (impersonated) session and
   * issues a fresh one for the original admin. Callers must ensure
   * `session.impersonatedByAdminId` is set before calling this (the
   * controller does; see `AdminUsersController.exitImpersonation`).
   */
  async exitImpersonation(
    currentToken: string,
    impersonatedByAdminId: string,
    ip: string,
  ): Promise<ExitImpersonationResult> {
    await this.sessions.revoke(currentToken);

    const { token, expiresAt } = await this.sessions.issue(
      impersonatedByAdminId,
      false,
    );

    const admin = await this.prisma.user.findUnique({
      where: { id: impersonatedByAdminId },
    });
    if (!admin) {
      throw userNotFoundError();
    }

    await this.audit.log({
      actorId: impersonatedByAdminId,
      action: 'admin.impersonate.exit',
      targetType: 'User',
      targetId: impersonatedByAdminId,
      ip,
    });

    return {
      user: toSessionUser(admin),
      token,
      expiresAt,
    };
  }
}
