import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { SessionUser } from '@rezerval/shared';
import { AppModule } from '../app.module';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { GoogleService, type GoogleProfile } from './google.service';

const TEST_EMAIL_DOMAIN = 'google-e2e-test.rezerval.az';

type SessionResponseBody = { user: SessionUser };
type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

function sessionCookie(res: request.Response): string {
  const cookies = res.headers['set-cookie'] as unknown as string[] | undefined;
  if (!cookies || cookies.length === 0) {
    throw new Error('Expected a Set-Cookie header, got none');
  }
  const cookie = cookies.find((c) => c.startsWith('rezerval_session='));
  if (!cookie) {
    throw new Error(
      `Expected a rezerval_session cookie, got: ${cookies.join(' | ')}`,
    );
  }
  return cookie;
}

describe('Google OAuth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let googleService: GoogleService;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailerService)
      .useValue({ send: jest.fn().mockResolvedValue(undefined) })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = moduleRef.get(PrismaService);
    googleService = moduleRef.get(GoogleService);
  });

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    // AuditLog.actorId isn't a Prisma relation (plain nullable String), so
    // it isn't cascade-deleted with the user -- collect the ids first.
    const testUsers = await prisma.user.findMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
      select: { id: true },
    });
    await prisma.auditLog.deleteMany({
      where: { actorId: { in: testUsers.map((u) => u.id) } },
    });
    await prisma.session.deleteMany({
      where: { user: { email: { contains: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await app.close();
  });

  /** Hits the real `GET /auth/google` and extracts the Redis-backed `state` from the redirect. */
  async function fetchState(): Promise<string> {
    const res = await request(httpServer())
      .get('/api/v1/auth/google')
      .expect(302);
    const location = new URL(res.headers.location);
    const state = location.searchParams.get('state');
    if (!state) {
      throw new Error(`Expected a state param, got: ${location.toString()}`);
    }
    return state;
  }

  /** Stubs the isolated token-exchange method (brief: tests stub this instead of calling Google). */
  function stubExchange(profile: GoogleProfile): void {
    jest.spyOn(googleService, 'exchangeCode').mockResolvedValue(profile);
  }

  function callback(code: string, state: string) {
    return request(httpServer())
      .get('/api/v1/auth/google/callback')
      .query({ code, state });
  }

  describe('GET /auth/google', () => {
    it('302s to the Google consent screen with scope=openid email profile and a state param', async () => {
      const res = await request(httpServer())
        .get('/api/v1/auth/google')
        .expect(302);

      const location = new URL(res.headers.location);
      expect(location.origin + location.pathname).toBe(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(location.searchParams.get('scope')).toBe('openid email profile');
      expect(location.searchParams.get('state')).toBeTruthy();
    });
  });

  describe('GET /auth/google/callback', () => {
    it('new Google profile: creates a User (CUSTOMER, profileComplete false), issues a session, redirects to complete-profile', async () => {
      const email = uniqueEmail('newuser');
      const state = await fetchState();
      stubExchange({
        googleId: `g-new-${Date.now()}`,
        email,
        emailVerified: true,
        name: 'New Google User',
      });

      const res = await callback('fake-code', state).expect(302);

      expect(res.headers.location).toBe(
        'http://localhost:3000/az/auth/complete-profile',
      );
      const cookie = sessionCookie(res);
      expect(cookie).toMatch(/HttpOnly/);

      const stored = await prisma.user.findUnique({ where: { email } });
      expect(stored).not.toBeNull();
      expect(stored!.roles).toEqual(['CUSTOMER']);
      expect(stored!.profileComplete).toBe(false);
      expect(stored!.fullName).toBe('New Google User');
      expect(stored!.preferredLanguage).toBe('az');

      const audit = await prisma.auditLog.findMany({
        where: { actorId: stored!.id },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0].action).toBe('auth.google.register');
    });

    it('existing email account (no googleId yet): links googleId, logs in, redirects to dashboard once profileComplete', async () => {
      const email = uniqueEmail('link');
      const existing = await prisma.user.create({
        data: {
          email,
          fullName: 'Existing User',
          roles: ['CUSTOMER'],
          profileComplete: true,
        },
      });

      const state = await fetchState();
      const googleId = `g-link-${Date.now()}`;
      stubExchange({
        googleId,
        email,
        emailVerified: true,
        name: 'Existing Google Name',
      });

      const res = await callback('fake-code', state).expect(302);

      expect(res.headers.location).toBe('http://localhost:3000/az/dashboard');
      expect(sessionCookie(res)).toMatch(/HttpOnly/);

      const updated = await prisma.user.findUnique({
        where: { id: existing.id },
      });
      expect(updated!.googleId).toBe(googleId);
      // Linking an existing account must not create a second row.
      expect(await prisma.user.count({ where: { email } })).toBe(1);

      // Linking an existing account is a login, not a registration.
      const audit = await prisma.auditLog.findMany({
        where: { actorId: existing.id },
      });
      expect(audit).toHaveLength(1);
      expect(audit[0].action).toBe('auth.google.login');
    });

    it('existing googleId match: logs straight in without creating or re-linking anything', async () => {
      const email = uniqueEmail('direct');
      const googleId = `g-direct-${Date.now()}`;
      await prisma.user.create({
        data: {
          email,
          fullName: 'Direct Login User',
          roles: ['CUSTOMER'],
          profileComplete: true,
          googleId,
        },
      });

      const state = await fetchState();
      stubExchange({
        googleId,
        email,
        emailVerified: true,
        name: 'Direct Login Google Name',
      });

      const res = await callback('fake-code', state).expect(302);

      expect(res.headers.location).toBe('http://localhost:3000/az/dashboard');
      expect(sessionCookie(res)).toMatch(/HttpOnly/);
      expect(await prisma.user.count({ where: { email } })).toBe(1);

      const stored = await prisma.user.findUnique({ where: { email } });
      // fullName from the (now-stubbed) Google profile must NOT overwrite
      // the existing account on a straight-login match.
      expect(stored!.fullName).toBe('Direct Login User');
    });

    it('unverified Google email -> 403, no session cookie, no user created', async () => {
      const email = uniqueEmail('unverified');
      const state = await fetchState();
      stubExchange({
        googleId: `g-unverified-${Date.now()}`,
        email,
        emailVerified: false,
        name: 'Unverified User',
      });

      const res = await callback('fake-code', state).expect(403);

      expect((res.body as ApiErrorBody).statusCode).toBe(403);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    });

    it('disabled user (matched by googleId) -> 403, no session', async () => {
      const email = uniqueEmail('disabled-google');
      const googleId = `g-disabled-${Date.now()}`;
      await prisma.user.create({
        data: {
          email,
          fullName: 'Disabled User',
          roles: ['CUSTOMER'],
          profileComplete: true,
          googleId,
          isDisabled: true,
        },
      });

      const state = await fetchState();
      stubExchange({
        googleId,
        email,
        emailVerified: true,
        name: 'Disabled Google Name',
      });

      const res = await callback('fake-code', state).expect(403);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('disabled user (matched by verified email, no googleId yet) -> 403, no session, googleId not linked', async () => {
      const email = uniqueEmail('disabled-email');
      const existing = await prisma.user.create({
        data: {
          email,
          fullName: 'Disabled Email User',
          roles: ['CUSTOMER'],
          profileComplete: true,
          isDisabled: true,
        },
      });

      const state = await fetchState();
      stubExchange({
        googleId: `g-disabled-email-${Date.now()}`,
        email,
        emailVerified: true,
        name: 'Disabled Email Google Name',
      });

      const res = await callback('fake-code', state).expect(403);
      expect(res.headers['set-cookie']).toBeUndefined();

      const stillNoGoogleId = await prisma.user.findUnique({
        where: { id: existing.id },
      });
      expect(stillNoGoogleId!.googleId).toBeNull();
    });

    it('unknown state -> 403', async () => {
      await callback('fake-code', 'not-a-real-state').expect(403);
    });

    it('state is single-use: replaying the same state a second time -> 403', async () => {
      const email = uniqueEmail('replay');
      const state = await fetchState();
      stubExchange({
        googleId: `g-replay-${Date.now()}`,
        email,
        emailVerified: true,
        name: 'Replay User',
      });

      await callback('fake-code', state).expect(302);
      await callback('fake-code', state).expect(403);
    });

    it('missing code: rejects (403) WITHOUT burning the state -- a follow-up request with the same state and a real code still succeeds', async () => {
      const email = uniqueEmail('missing-code');
      const state = await fetchState();

      await request(httpServer())
        .get('/api/v1/auth/google/callback')
        .query({ state }) // no `code`
        .expect(403);

      stubExchange({
        googleId: `g-missing-code-${Date.now()}`,
        email,
        emailVerified: true,
        name: 'Missing Code Retry User',
      });
      await callback('fake-code', state).expect(302);
    });
  });

  describe('POST /auth/complete-profile', () => {
    /** Logs a brand-new Google user in via the callback; returns their session cookie. */
    async function loginNewGoogleUser(email: string): Promise<string> {
      const state = await fetchState();
      stubExchange({
        googleId: `g-cp-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        email,
        emailVerified: true,
        name: 'Complete Profile User',
      });
      const res = await callback('fake-code', state).expect(302);
      return sessionCookie(res).split(';')[0];
    }

    it('sets profileComplete true and persists the submitted fields', async () => {
      const email = uniqueEmail('cp-ok');
      const cookie = await loginNewGoogleUser(email);

      const res = await request(httpServer())
        .post('/api/v1/auth/complete-profile')
        .set('Cookie', cookie)
        .send({
          phone: '+994501234567',
          preferredLanguage: 'ru',
          fullName: 'Updated Full Name',
        })
        .expect(200);

      expect((res.body as SessionResponseBody).user.profileComplete).toBe(true);

      const stored = await prisma.user.findUnique({ where: { email } });
      expect(stored!.profileComplete).toBe(true);
      expect(stored!.phone).toBe('+994501234567');
      expect(stored!.preferredLanguage).toBe('ru');
      expect(stored!.fullName).toBe('Updated Full Name');
    });

    it('rejects a phone number that is not in +994XXXXXXXXX format (400)', async () => {
      const email = uniqueEmail('cp-badphone');
      const cookie = await loginNewGoogleUser(email);

      const res = await request(httpServer())
        .post('/api/v1/auth/complete-profile')
        .set('Cookie', cookie)
        .send({ phone: '0501234567', preferredLanguage: 'az' })
        .expect(400);
      expect((res.body as ApiErrorBody).statusCode).toBe(400);
    });

    it('requires authentication (401 without a session cookie)', async () => {
      await request(httpServer())
        .post('/api/v1/auth/complete-profile')
        .send({ phone: '+994501234567', preferredLanguage: 'az' })
        .expect(401);
    });
  });
});
