import { randomBytes } from 'crypto';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { Locale, Role, type User } from '@prisma/client';
import type Redis from 'ioredis';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { REDIS_CLIENT } from '../core/redis.module';
import type { CompleteProfileRequest } from './auth.schemas';
import { SessionService } from './session.service';
import { normalizeEmail } from './util/normalize-email';

/** Result of a Google token exchange, isolated so tests can stub it (see brief). */
export type GoogleProfile = {
  googleId: string;
  email: string;
  emailVerified: boolean;
  name: string;
};

/** Result of `loginOrRegister`: the resolved `User` row plus a freshly issued session. */
export type GoogleLoginResult = {
  user: User;
  token: string;
  expiresAt: Date;
};

const STATE_KEY_PREFIX = 'oauth:google:state:';
const STATE_TTL_SECONDS = 10 * 60; // 10 minutes (endpoint contract)

function forbidden(message: string): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    message,
  });
}

/**
 * Google OAuth: authorize-URL/state issuance, the token exchange (isolated
 * in `exchangeCode` so e2e tests can stub it instead of calling Google), and
 * the account-matching/creation logic that turns a Google profile into a
 * session. `GoogleController` is a thin HTTP adapter over this, same split
 * as `AuthController`/`AuthService`.
 */
@Injectable()
export class GoogleService {
  private readonly client: OAuth2Client;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(APP_CONFIG) private readonly config: EnvConfig,
  ) {
    this.client = new OAuth2Client({
      clientId: this.config.GOOGLE_CLIENT_ID,
      clientSecret: this.config.GOOGLE_CLIENT_SECRET,
      redirectUri: `${this.config.API_ORIGIN}/api/v1/auth/google/callback`,
    });
  }

  /**
   * Generates a random single-use state token and stores it in Redis with a
   * 10-min TTL (endpoint contract). `consumeState` is the only way it's
   * ever read back, and deletes it on read -- so a state can be redeemed at
   * most once.
   */
  async createState(): Promise<string> {
    const state = randomBytes(32).toString('hex');
    await this.redis.set(
      `${STATE_KEY_PREFIX}${state}`,
      '1',
      'EX',
      STATE_TTL_SECONDS,
    );
    return state;
  }

  /**
   * Redeems a state token: `true` iff it existed (and hadn't already been
   * consumed). Uses `GETDEL` (atomic get+delete in one round-trip) rather
   * than a separate `GET` then `DEL` -- two round-trips would let two
   * concurrent callbacks with the same state both observe it present before
   * either deletes it, both returning `true` and violating single-use.
   */
  async consumeState(state: string): Promise<boolean> {
    const key = `${STATE_KEY_PREFIX}${state}`;
    const existed = await this.redis.getdel(key);
    return existed !== null;
  }

  /** Builds the Google consent-screen URL for `GET /auth/google`. */
  buildAuthUrl(state: string): string {
    return this.client.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      state,
    });
  }

  /**
   * Exchanges an authorization `code` for tokens, verifies+decodes the
   * `id_token` (via `google-auth-library`'s `OAuth2Client`, never hand-rolled
   * JWT verification), and returns the profile fields this app cares about.
   * Isolated as its own method precisely so e2e tests can stub it instead of
   * hitting Google.
   */
  async exchangeCode(code: string): Promise<GoogleProfile> {
    const { tokens } = await this.client.getToken(code);
    if (!tokens.id_token) {
      throw forbidden('Google did not return an id_token');
    }

    const ticket = await this.client.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.config.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email) {
      throw forbidden('Google id_token is missing sub/email');
    }

    return {
      googleId: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified ?? false,
      name: payload.name ?? payload.email,
    };
  }

  /**
   * Matches/creates the `User` for a verified Google profile and issues a
   * session, per the endpoint contract:
   * - `googleId` already on a `User` -> that user logs in.
   * - else a `User` exists with the (normalized) verified email -> link
   *   `googleId` onto it, then log in.
   * - else create a new `User` (`roles: [CUSTOMER]`, `profileComplete: false`,
   *   `fullName` from Google, `preferredLanguage: az`), then log in.
   *
   * Throws 403 for an unverified Google email or a disabled account (no
   * session issued in either case).
   */
  async loginOrRegister(
    profile: GoogleProfile,
    ip: string,
  ): Promise<GoogleLoginResult> {
    if (!profile.emailVerified) {
      throw forbidden('Google email is not verified');
    }

    const email = normalizeEmail(profile.email);

    let user = await this.prisma.user.findUnique({
      where: { googleId: profile.googleId },
    });
    let action = 'auth.google.login';

    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        if (byEmail.isDisabled) {
          throw forbidden('Account is disabled');
        }
        user = await this.prisma.user.update({
          where: { id: byEmail.id },
          data: { googleId: profile.googleId },
        });
      } else {
        user = await this.prisma.user.create({
          data: {
            email,
            googleId: profile.googleId,
            fullName: profile.name,
            roles: [Role.CUSTOMER],
            profileComplete: false,
            preferredLanguage: Locale.az,
          },
        });
        action = 'auth.google.register';
      }
    } else if (user.isDisabled) {
      throw forbidden('Account is disabled');
    }

    const { token, expiresAt } = await this.sessions.issue(user.id, false);

    await this.audit.log({ actorId: user.id, action, ip });

    return { user, token, expiresAt };
  }

  /** `POST /auth/complete-profile`: sets `profileComplete: true` + provided fields. */
  async completeProfile(
    userId: string,
    dto: CompleteProfileRequest,
  ): Promise<User> {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        phone: dto.phone,
        preferredLanguage: dto.preferredLanguage,
        fullName: dto.fullName,
        dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : undefined,
        gender: dto.gender,
        profileComplete: true,
      },
    });
  }
}
