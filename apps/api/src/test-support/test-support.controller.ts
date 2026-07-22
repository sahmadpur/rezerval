import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Post,
  Query,
} from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../core/redis.module';
import { DunningService } from '../billing/dunning.service';
import { InvoicingService } from '../billing/invoicing.service';
import { readLastMail } from './mail-inbox.util';

type AdvanceInvoicingBody = {
  simulatedDateIso?: string;
};

/**
 * Test-only HTTP surface for the Playwright E2E suite. Only reachable when
 * `TestSupportModule` is mounted, which only happens when
 * `isTestSupportEnabled()` is true (see `app.module.ts`) -- in every real
 * deployment this controller does not exist, so these routes 404.
 *
 * Mounted at `/test/*` (i.e. `/api/v1/test/*` once the app's global prefix
 * is applied).
 */
@Controller('test')
export class TestSupportController {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly invoicing: InvoicingService,
    private readonly dunning: DunningService,
  ) {}

  /**
   * Returns the OTP code from the most recently *rendered* `otp_code` mail
   * for `email`, as recorded by `MailerService`'s optional test-mail-recorder
   * hook (`test:lastmail:<email>` in Redis, 10 min TTL). OTP codes are
   * stored SHA-256-hashed in Postgres (`OtpCode.codeHash`) and therefore
   * cannot be read back from the DB -- this is the only way to recover the
   * plaintext code in an automated test.
   *
   * Also returns `locale`/`subject` alongside `code` (beyond the `{ code }`
   * the task brief specifies) so `locale.spec.ts` can assert which
   * language the mail actually rendered in, without a second endpoint.
   */
  @Get('last-otp')
  async lastOtp(
    @Query('email') email?: string,
  ): Promise<{ code: string; locale: string; subject: string }> {
    if (!email) {
      throw new BadRequestException('email query parameter is required');
    }

    const mail = await readLastMail(this.redis, email);
    if (!mail || mail.type !== 'otp_code') {
      throw new NotFoundException(
        `No recorded OTP mail for "${email}" (expired, never sent, or test support was not enabled when it was sent)`,
      );
    }

    const code = mail.params.code;
    if (typeof code !== 'string') {
      throw new NotFoundException(
        `Recorded mail for "${email}" has no OTP code`,
      );
    }

    return { code, locale: mail.locale, subject: mail.subject };
  }

  /**
   * Runs `InvoicingService.runDaily` then `DunningService.runDaily` as of
   * `simulatedDateIso`, exactly as the real daily billing cron does (see
   * `billing/invoicing.processor.ts`), and reports how many invoices were
   * created. Lets Playwright "time-travel" past a subscription's billing
   * anchor day without waiting for the real cron or mocking the system
   * clock in-process.
   */
  @Post('advance-invoicing')
  async advanceInvoicing(
    @Body() body: AdvanceInvoicingBody,
  ): Promise<{ invoicesCreated: number }> {
    if (!body?.simulatedDateIso) {
      throw new BadRequestException('simulatedDateIso is required');
    }

    const simulatedDate = new Date(body.simulatedDateIso);
    if (Number.isNaN(simulatedDate.getTime())) {
      throw new BadRequestException(
        'simulatedDateIso must be a valid ISO date string',
      );
    }

    const { created } = await this.invoicing.runDaily(simulatedDate);
    await this.dunning.runDaily(simulatedDate);

    return { invoicesCreated: created };
  }

  /**
   * Clears every `OtpService` request-rate-limit counter (`otp:req:email:*`
   * / `otp:req:ip:*` in Redis -- see `auth/otp.service.ts#enforceRateLimit`).
   *
   * OTP requests are rate-limited per-email *and* per-IP (max 3 / 15 min,
   * Global Constraints) -- every request Playwright makes shares one IP
   * (the test runner's), so a suite that registers/logs-in more than a
   * handful of users in a 15-minute window hits the per-IP ceiling almost
   * immediately, well before any real abuse pattern would. Real users are
   * never behind a shared IP at this volume, so this doesn't paper over an
   * actual product concern -- it exists purely because automated E2E
   * testing itself looks like a burst of traffic from one address.
   * Production `OtpService` logic (`enforceRateLimit`,
   * `MAX_REQUESTS_PER_WINDOW`) is completely untouched; this only ever
   * deletes Redis keys, and only exists while test support is enabled.
   */
  @Post('reset-otp-rate-limit')
  async resetOtpRateLimit(): Promise<{ cleared: number }> {
    let cleared = 0;
    let cursor = '0';
    do {
      const [nextCursor, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        'otp:req:*',
        'COUNT',
        100,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        cleared += await this.redis.del(...keys);
      }
    } while (cursor !== '0');
    return { cleared };
  }
}
