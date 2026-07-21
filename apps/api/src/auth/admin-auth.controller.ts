import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { OtpPurpose } from '@prisma/client';
import type Redis from 'ioredis';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../core/prisma.service';
import { REDIS_CLIENT } from '../core/redis.module';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import type { AdminOtpLoginRequest } from './admin-auth.schemas';
import { adminOtpLoginSchema } from './admin-auth.schemas';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';
import { toSessionUser } from './session-user.mapper';
import { normalizeEmail } from './util/normalize-email';
import { SESSION_COOKIE_NAME, sessionCookieOptions } from './session-cookie';

/** Must match the prefix `AuthService.login()` writes for a pending admin 2FA. */
const ADMIN_2FA_PENDING_PREFIX = 'admin2fa:pending:';

function clientIp(req: Request): string {
  return req.ip ?? '';
}

function invalidOtpError(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    error: 'Unauthorized',
    message: 'Invalid or expired code',
  });
}

/**
 * Completes the second step of admin login (Task 1.8). `AuthService.login()`
 * (Task 1.6) already did the password check for an `ADMIN` account: instead
 * of issuing a session, it set a short-lived `admin2fa:pending:<email>`
 * redis flag and emailed an `ADMIN_2FA` OTP. This controller is the only
 * thing that can turn that pending state into an actual session.
 *
 * Deliberately a separate controller (not a method on `AuthController`) --
 * see the Task 1.8 file-ownership split; `AuthController`/`AuthService`
 * belong to Task 1.6 and aren't touched here.
 */
@Controller('auth')
export class AdminAuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  @Post('login/admin-otp')
  @HttpCode(HttpStatus.OK)
  async adminOtpLogin(
    @Body(new ZodValidationPipe(adminOtpLoginSchema))
    dto: AdminOtpLoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const email = normalizeEmail(dto.email);
    const pendingKey = `${ADMIN_2FA_PENDING_PREFIX}${email}`;

    const pending = await this.redis.get(pendingKey);
    if (!pending) {
      // No completed password step (or it expired/was already used) --
      // same 401 as a wrong code so this can't be used to probe which
      // emails belong to admins.
      throw invalidOtpError();
    }

    const consumed = await this.otp.verify(
      email,
      OtpPurpose.ADMIN_2FA,
      dto.code,
    );
    if (!consumed) {
      // Wrong/expired code: the pending flag is intentionally left in place
      // so the client can retry with the correct code within its own TTL
      // (the OTP's own 5-attempt cap still applies).
      throw invalidOtpError();
    }

    // Single-use: this pending state can't be replayed for a second session.
    await this.redis.del(pendingKey);

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.isDisabled) {
      throw invalidOtpError();
    }

    // Always 24h -- `rememberMe` is not part of this endpoint's contract.
    const { token, expiresAt } = await this.sessions.issue(user.id, false);

    await this.audit.log({
      actorId: user.id,
      action: 'auth.admin_login',
      ip: clientIp(req),
    });

    res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));
    return { user: toSessionUser(user) };
  }
}
