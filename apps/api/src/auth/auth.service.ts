import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { OtpPurpose, Role } from '@prisma/client';
import type Redis from 'ioredis';
import type {
  LoginPasswordRequest,
  RegisterCompleteRequest,
  SessionUser,
} from '@rezerval/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import { REDIS_CLIENT } from '../core/redis.module';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';
import { toSessionUser } from './session-user.mapper';
import { normalizeEmail } from './util/normalize-email';

/** Redis key prefix + TTL for the "admin passed password, awaiting OTP" flag. */
const ADMIN_2FA_PENDING_PREFIX = 'admin2fa:pending:';
const ADMIN_2FA_PENDING_TTL_SECONDS = 10 * 60;

export type IssuedSession = {
  user: SessionUser;
  token: string;
  expiresAt: Date;
};

function invalidCodeError(): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: 'Invalid or expired code',
  });
}

function invalidCredentialsError(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    error: 'Unauthorized',
    message: 'Invalid email or password',
  });
}

/**
 * Business logic for registration, login (password + OTP), password reset,
 * and logout. `AuthController` is a thin HTTP adapter over this; see
 * `SessionGuard`/`SessionService` for the cookie/session mechanics.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** `POST /register/start`: always sends an OTP + always "succeeds" (no enumeration). */
  async registerStart(email: string, ip: string): Promise<void> {
    const normalized = normalizeEmail(email);
    await this.otp.request(normalized, OtpPurpose.REGISTER, ip);
  }

  /**
   * `POST /register/verify`: peek-only check (attempt-counted, does not
   * consume). Throws on an invalid/expired code instead of returning
   * `{ verified: false }` -- there is no successful-but-false response
   * shape per the brief, only `{ verified: true }` on success.
   */
  async registerVerify(
    email: string,
    code: string,
  ): Promise<{ verified: true }> {
    const normalized = normalizeEmail(email);
    const ok = await this.otp.peek(normalized, OtpPurpose.REGISTER, code);
    if (!ok) {
      throw invalidCodeError();
    }
    return { verified: true };
  }

  /**
   * `POST /register/complete`: re-verifies (this time consuming) the code,
   * creates the `User` (roles `[CUSTOMER]`, `profileComplete: true`), and
   * issues a session.
   */
  async registerComplete(
    dto: RegisterCompleteRequest,
    ip: string,
  ): Promise<IssuedSession> {
    const email = normalizeEmail(dto.email);

    // Code validity is checked BEFORE the existing-user lookup, and with an
    // identical error (400, same body) regardless of whether the email is
    // registered. Otherwise an attacker could POST any target email + a
    // garbage code and use 409-vs-400 as an unthrottled account-enumeration
    // oracle (the existing-user check has no rate limit of its own; only
    // OTP verification does). `peek()` (attempt-counted, non-consuming) is
    // used for this initial gate so a legitimate user retrying against an
    // already-taken email doesn't burn their one valid code before ever
    // reaching the 409.
    const codeIsValid = await this.otp.peek(
      email,
      OtpPurpose.REGISTER,
      dto.code,
    );
    if (!codeIsValid) {
      throw invalidCodeError();
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      // Only reachable with a correct code, i.e. proven inbox access -- at
      // that point confirming "already registered" isn't an enumeration
      // leak (the caller could just try to log in instead).
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        message: 'Email is already registered',
      });
    }

    // Re-check (this time consuming) immediately before creating the user.
    // Same code, so this should always succeed given `peek()` just passed;
    // this is what actually burns the code lock-out attempt count.
    const consumed = await this.otp.verify(
      email,
      OtpPurpose.REGISTER,
      dto.code,
    );
    if (!consumed) {
      throw invalidCodeError();
    }

    const passwordHash = (await argon2.hash(dto.password, {
      type: argon2.argon2id,
    })) as string;

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName,
        phone: dto.phone,
        preferredLanguage: dto.preferredLanguage,
        dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
        gender: dto.gender,
        roles: [Role.CUSTOMER],
        profileComplete: true,
      },
    });

    const { token, expiresAt } = await this.sessions.issue(user.id, false);

    await this.audit.log({ actorId: user.id, action: 'auth.register', ip });

    return { user: toSessionUser(user), token, expiresAt };
  }

  /**
   * `POST /login`: password login. An `ADMIN` account never gets a session
   * from this endpoint -- it stashes a short-lived "pending 2FA" redis flag
   * and sends an `ADMIN_2FA` OTP instead; completing that flow is Task 1.8's
   * `/auth/login/admin-otp` endpoint.
   */
  async login(
    dto: LoginPasswordRequest,
    ip: string,
  ): Promise<{ requiresOtp: true } | IssuedSession> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || !user.passwordHash || user.isDisabled) {
      // Same error for "no such user", "no password set" (e.g. Google-only
      // account), and "disabled" -- none of these should be distinguishable
      // to the caller.
      throw invalidCredentialsError();
    }

    const passwordOk = await argon2.verify(user.passwordHash, dto.password);
    if (!passwordOk) {
      throw invalidCredentialsError();
    }

    if (user.roles.includes(Role.ADMIN)) {
      await this.redis.set(
        `${ADMIN_2FA_PENDING_PREFIX}${email}`,
        '1',
        'EX',
        ADMIN_2FA_PENDING_TTL_SECONDS,
      );
      await this.otp.request(
        email,
        OtpPurpose.ADMIN_2FA,
        ip,
        user.preferredLanguage,
      );
      return { requiresOtp: true };
    }

    const { token, expiresAt } = await this.sessions.issue(
      user.id,
      dto.rememberMe ?? false,
    );

    await this.audit.log({ actorId: user.id, action: 'auth.login', ip });

    return { user: toSessionUser(user), token, expiresAt };
  }

  /** `POST /login/otp/start`: passwordless-login OTP request (`OtpPurpose.LOGIN`). */
  async loginOtpStart(email: string, ip: string): Promise<void> {
    const normalized = normalizeEmail(email);
    await this.otp.request(normalized, OtpPurpose.LOGIN, ip);
  }

  /** `POST /login/otp/complete`: consumes the LOGIN OTP and issues a session. */
  async loginOtpComplete(
    email: string,
    code: string,
    rememberMe: boolean,
    ip: string,
  ): Promise<IssuedSession> {
    const normalized = normalizeEmail(email);
    const ok = await this.otp.verify(normalized, OtpPurpose.LOGIN, code);
    if (!ok) {
      throw invalidCodeError();
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
    });
    if (!user || user.isDisabled) {
      throw invalidCredentialsError();
    }
    if (user.roles.includes(Role.ADMIN)) {
      // Global Constraints: an ADMIN never gets a session outside the
      // password + 2FA gated path -- a bare OTP-login can't skip that.
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        message: 'Admins must sign in with a password',
      });
    }

    const { token, expiresAt } = await this.sessions.issue(user.id, rememberMe);

    await this.audit.log({ actorId: user.id, action: 'auth.login', ip });

    return { user: toSessionUser(user), token, expiresAt };
  }

  /** `POST /password-reset/start`: always sends an OTP (no enumeration). */
  async passwordResetStart(email: string, ip: string): Promise<void> {
    const normalized = normalizeEmail(email);
    await this.otp.request(normalized, OtpPurpose.RESET, ip);
  }

  /**
   * `POST /password-reset/complete`: consumes the RESET OTP, sets the new
   * password, and revokes every existing session for the user (a password
   * reset should not leave old sessions valid).
   */
  async passwordResetComplete(
    email: string,
    code: string,
    newPassword: string,
  ): Promise<void> {
    const normalized = normalizeEmail(email);
    const ok = await this.otp.verify(normalized, OtpPurpose.RESET, code);
    if (!ok) {
      throw invalidCodeError();
    }

    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
    });
    if (!user) {
      // The code was valid (sent+consumed for this email), but there's no
      // account to update -- nothing left to do. Not an error: surfacing a
      // different response here would re-introduce enumeration.
      return;
    }

    const passwordHash = (await argon2.hash(newPassword, {
      type: argon2.argon2id,
    })) as string;

    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    await this.sessions.revokeAllForUser(user.id);
  }

  /** `POST /logout`: revokes the session behind the given cookie token. */
  async logout(token: string, actorId: string, ip: string): Promise<void> {
    await this.sessions.revoke(token);
    await this.audit.log({ actorId, action: 'auth.logout', ip });
  }
}
