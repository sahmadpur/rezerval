import { createHash, randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import type { Session, User } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';

/** 30 days (Global Constraints: "30 d with rememberMe"). */
const REMEMBER_ME_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 24 hours (Global Constraints: "else 24 h"). */
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export type SessionWithUser = Session & { user: User };

/**
 * Issues, looks up, and revokes `Session` rows. The opaque token handed to
 * the client (via the `rezerval_session` cookie) is 32 random bytes; only
 * its SHA-256 hash is ever persisted (Global Constraints), so a leaked DB
 * row can't be replayed as a cookie.
 */
@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async issue(
    userId: string,
    rememberMe: boolean,
    impersonatedByAdminId?: string,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('hex');
    const tokenHash = sha256Hex(token);
    const ttlMs = rememberMe ? REMEMBER_ME_TTL_MS : DEFAULT_TTL_MS;
    const expiresAt = new Date(Date.now() + ttlMs);

    await this.prisma.session.create({
      data: { tokenHash, userId, impersonatedByAdminId, expiresAt },
    });

    return { token, expiresAt };
  }

  /**
   * Looks up the session for a raw (unhashed) cookie token. Returns `null`
   * for an unknown token or one that has expired -- callers (`SessionGuard`)
   * treat both identically (401), never distinguishing "expired" from
   * "doesn't exist" to a client.
   */
  async findValid(token: string): Promise<SessionWithUser | null> {
    const tokenHash = sha256Hex(token);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session) {
      return null;
    }
    if (session.expiresAt.getTime() < Date.now()) {
      return null;
    }
    return session;
  }

  /** Revokes the single session matching this cookie token (idempotent). */
  async revoke(token: string): Promise<void> {
    const tokenHash = sha256Hex(token);
    await this.prisma.session.deleteMany({ where: { tokenHash } });
  }

  /**
   * Revokes every session for a user. Used after a password reset so a
   * stolen-but-not-yet-noticed session can't outlive the credential change.
   */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { userId } });
  }
}
