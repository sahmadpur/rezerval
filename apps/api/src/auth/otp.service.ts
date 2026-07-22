import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Locale, OtpPurpose } from '@prisma/client';
import type Redis from 'ioredis';
import { PrismaService } from '../core/prisma.service';
import { REDIS_CLIENT } from '../core/redis.module';
import { MailerService } from '../notifications/mailer.service';

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_REQUESTS_PER_WINDOW = 3;
const RATE_LIMIT_WINDOW_SECONDS = 15 * 60; // 15 minutes

/**
 * Thrown by `OtpService.request()` when the per-email or per-IP request
 * rate limit (3 requests / 15 min) is exceeded. Nest has no built-in
 * "429 Too Many Requests" exception class, so this is a small wrapper
 * around `HttpException`.
 */
export class TooManyRequestsException extends HttpException {
  constructor() {
    super('OTP_RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS);
  }
}

function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Constant-time comparison of two SHA-256 hex digests. */
function hashesEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex, 'hex');
  const b = Buffer.from(bHex, 'hex');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

/**
 * Issues and verifies one-time-passcodes (email OTP) used for registration,
 * login, password reset, and admin 2FA. See Global Constraints: 6-digit
 * code, 10 min expiry, max 5 verify attempts, max 3 requests / 15 min per
 * email and per IP, codes stored SHA-256-hashed (never plaintext).
 */
@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly mailer: MailerService,
  ) {}

  /**
   * Enforces the per-email and per-IP rate limit, generates a new 6-digit
   * code, invalidates any prior unconsumed code for the same email+purpose,
   * persists the SHA-256 hash (10 min expiry), and sends the `otp_code`
   * email.
   *
   * `locale` is an optional override of the recipient's `preferredLanguage`
   * lookup (used e.g. by callers that already know the caller's locale from
   * request context). When omitted, the recipient's `User.preferredLanguage`
   * is looked up by email; if no `User` exists yet (registration case),
   * the default locale `az` is used.
   */
  async request(
    email: string,
    purpose: OtpPurpose,
    ip: string,
    locale?: Locale,
  ): Promise<void> {
    await this.enforceRateLimit(`otp:req:email:${email}`);
    await this.enforceRateLimit(`otp:req:ip:${ip}`);

    const code = generateOtpCode();
    const codeHash = sha256Hex(code);
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MS);

    await this.prisma.$transaction([
      this.prisma.otpCode.updateMany({
        where: { email, purpose, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      this.prisma.otpCode.create({
        data: { email, codeHash, purpose, expiresAt },
      }),
    ]);

    const resolvedLocale = locale ?? (await this.resolveLocale(email));
    await this.mailer.send(email, 'otp_code', resolvedLocale, {
      code,
      purpose,
    });
  }

  /**
   * Verifies `code` against the latest unconsumed OTP for email+purpose.
   * Returns `false` (never throws) for: no matching code, expired code,
   * already-consumed code, more than 5 prior attempts, or a wrong code.
   * On success, marks the code consumed so it cannot be reused.
   */
  async verify(
    email: string,
    purpose: OtpPurpose,
    code: string,
  ): Promise<boolean> {
    return this.checkCode(email, purpose, code, { consume: true });
  }

  /**
   * Same validity check as `verify()` (also attempt-counted: a wrong guess
   * here still counts toward the 5-attempt limit), but does NOT mark the
   * code consumed on success. Used by `/register/verify`, which lets the
   * client confirm a code is correct before submitting the rest of the
   * registration form; the code is only actually consumed later, by the
   * `verify()` call inside `/register/complete`.
   */
  async peek(
    email: string,
    purpose: OtpPurpose,
    code: string,
  ): Promise<boolean> {
    return this.checkCode(email, purpose, code, { consume: false });
  }

  private async checkCode(
    email: string,
    purpose: OtpPurpose,
    code: string,
    options: { consume: boolean },
  ): Promise<boolean> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { email, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!otp) {
      return false;
    }
    if (otp.expiresAt.getTime() < Date.now()) {
      return false;
    }
    if (otp.attemptCount >= MAX_VERIFY_ATTEMPTS) {
      return false;
    }

    await this.prisma.otpCode.update({
      where: { id: otp.id },
      data: { attemptCount: { increment: 1 } },
    });

    if (!hashesEqual(sha256Hex(code), otp.codeHash)) {
      return false;
    }

    if (options.consume) {
      await this.prisma.otpCode.update({
        where: { id: otp.id },
        data: { consumedAt: new Date() },
      });
    }

    return true;
  }

  private async enforceRateLimit(key: string): Promise<void> {
    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.expire(key, RATE_LIMIT_WINDOW_SECONDS);
    }
    if (count > MAX_REQUESTS_PER_WINDOW) {
      throw new TooManyRequestsException();
    }
  }

  private async resolveLocale(email: string): Promise<Locale> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { preferredLanguage: true },
    });
    return user?.preferredLanguage ?? Locale.az;
  }
}
