import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { ZodValidationPipe } from '../core/zod-validation.pipe';
import type { CompleteProfileRequest } from './auth.schemas';
import { completeProfileSchema } from './auth.schemas';
import { SessionGuard } from './guards/session.guard';
import { GoogleService } from './google.service';
import { SESSION_COOKIE_NAME, sessionCookieOptions } from './session-cookie';
import { toSessionUser } from './session-user.mapper';

/** `req.ip` is `''`/`undefined` only in contrived test setups; never real traffic. */
function clientIp(req: Request): string {
  return req.ip ?? '';
}

function invalidStateError(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    message: 'Invalid or expired state',
  });
}

function missingCodeError(): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    message: 'Missing code',
  });
}

/**
 * Google OAuth login/registration (Task 1.7) plus the post-signup
 * `POST /auth/complete-profile` step. Thin HTTP adapter over `GoogleService`
 * -- see that file for the state/token-exchange/account-matching logic.
 */
@Controller('auth')
export class GoogleController {
  constructor(
    private readonly google: GoogleService,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {}

  /** `GET /auth/google`: 302 to Google's consent screen with a fresh, Redis-backed `state`. */
  @Get('google')
  async start(@Res() res: Response): Promise<void> {
    const state = await this.google.createState();
    res.redirect(HttpStatus.FOUND, this.google.buildAuthUrl(state));
  }

  /**
   * `GET /auth/google/callback`: validates `state` (single-use), exchanges
   * `code`, matches/creates the `User`, issues a session cookie, and
   * redirects to the web app's complete-profile or dashboard route
   * (locale-prefixed `az`; the web middleware re-negotiates the locale).
   */
  @Get('google/callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    // Validate the cheap, local thing (code presence) before spending the
    // single-use state token -- a malformed request shouldn't burn a state
    // that a legitimate retry could still use.
    if (!code) {
      throw missingCodeError();
    }
    if (!state || !(await this.google.consumeState(state))) {
      throw invalidStateError();
    }

    const profile = await this.google.exchangeCode(code);
    const { user, token, expiresAt } = await this.google.loginOrRegister(
      profile,
      clientIp(req),
    );

    res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));

    const path = user.profileComplete
      ? '/az/dashboard'
      : '/az/auth/complete-profile';
    res.redirect(HttpStatus.FOUND, `${this.config.WEB_ORIGIN}${path}`);
  }

  /**
   * `POST /auth/complete-profile` (`SessionGuard`): sets `profileComplete: true`
   * and the submitted profile fields (phone, locale, ...) for the logged-in user.
   */
  @Post('complete-profile')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionGuard)
  async completeProfile(
    @Body(new ZodValidationPipe(completeProfileSchema))
    dto: CompleteProfileRequest,
    @Req() req: Request,
  ) {
    if (!req.user) {
      // Unreachable in practice -- SessionGuard throws first.
      throw new UnauthorizedException();
    }
    const user = await this.google.completeProfile(req.user.id, dto);
    return { user: toSessionUser(user) };
  }
}
