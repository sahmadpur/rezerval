import { createHash } from 'crypto';
import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type Redis from 'ioredis';
import type { SessionUser } from '@rezerval/shared';
import { AppModule } from '../app.module';
import { REDIS_CLIENT } from '../core/redis.module';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';

const TEST_EMAIL_DOMAIN = 'auth-e2e-test.rezerval.az';
const DEFAULT_PASSWORD = 'Password123!';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;

/** Response body shapes this spec asserts on (`res.body` is otherwise `any`). */
type SessionResponseBody = { user: SessionUser };
type MeResponseBody = { user: SessionUser; impersonatedBy?: string };
type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

/** Extracts the OTP code from the most recent `mailerSend` call. */
function lastSentCode(mailerSend: MailerSendMock): string {
  const calls = mailerSend.mock.calls;
  const params = calls[calls.length - 1][3];
  return params.code as string;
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

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;

  beforeAll(async () => {
    const send = jest.fn().mockResolvedValue(undefined) as MailerSendMock;

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailerService)
      .useValue({ send })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(REDIS_CLIENT);
    mailerSend = send;
  });

  /** `INestApplication.getHttpServer()` is typed `any`; this pins it down for supertest. */
  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  beforeEach(async () => {
    // Fresh OTP request-rate-limit counters per test -- otherwise the
    // shared per-IP limit (3 requests/15min) trips across tests, since
    // supertest requests all originate from the same loopback IP. Matches
    // the precedent in otp.service.spec.ts.
    await redis.flushall();
    mailerSend.mockClear();
  });

  afterAll(async () => {
    await prisma.session.deleteMany({
      where: { user: { email: { contains: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.otpCode.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await app.close();
  });

  /** Runs register/start + register/complete for a fresh user; returns nothing (caller re-fetches as needed). */
  async function registerUser(
    email: string,
    password: string = DEFAULT_PASSWORD,
    overrides: Partial<{
      fullName: string;
      phone: string;
      preferredLanguage: 'az' | 'ru' | 'en';
      dateOfBirth: string;
      gender: string;
    }> = {},
  ): Promise<void> {
    const server = httpServer();

    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email })
      .expect(204);

    const code = lastSentCode(mailerSend);

    await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email,
        code,
        password,
        fullName: overrides.fullName ?? 'Test User',
        phone: overrides.phone ?? '+994501234567',
        preferredLanguage: overrides.preferredLanguage ?? 'az',
        ...(overrides.dateOfBirth
          ? { dateOfBirth: overrides.dateOfBirth }
          : {}),
        ...(overrides.gender ? { gender: overrides.gender } : {}),
      })
      .expect(200);
  }

  it('registers a user end-to-end: start -> verify (peek) -> complete issues a session cookie', async () => {
    const email = uniqueEmail('register');
    const server = httpServer();

    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email })
      .expect(204);
    expect(mailerSend).toHaveBeenCalledTimes(1);

    const code = lastSentCode(mailerSend);

    const verifyRes = await request(server)
      .post('/api/v1/auth/register/verify')
      .send({ email, code })
      .expect(200);
    expect(verifyRes.body).toEqual({ verified: true });

    // /register/verify peeks -- it must NOT consume, so verifying the same
    // code again still succeeds.
    await request(server)
      .post('/api/v1/auth/register/verify')
      .send({ email, code })
      .expect(200);

    const completeRes = await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email,
        code,
        password: DEFAULT_PASSWORD,
        fullName: 'Register Flow User',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(200);

    expect((completeRes.body as SessionResponseBody).user).toMatchObject({
      email,
      fullName: 'Register Flow User',
      roles: ['CUSTOMER'],
      profileComplete: true,
    });

    const cookie = sessionCookie(completeRes);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const stored = await prisma.user.findUnique({ where: { email } });
    expect(stored).not.toBeNull();
    expect(stored!.roles).toEqual(['CUSTOMER']);
    expect(stored!.profileComplete).toBe(true);
  });

  it('register/complete consumes the code: replaying the same email+code after success is rejected (400, not a fresh 200/409)', async () => {
    const email = uniqueEmail('register-consume');
    const server = httpServer();

    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email })
      .expect(204);
    const code = lastSentCode(mailerSend);

    await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email,
        code,
        password: DEFAULT_PASSWORD,
        fullName: 'Consume Test User',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(200);

    // The user now exists, but replaying the same (already-consumed) code
    // must still 400 as an invalid code -- not fall through to a 409, and
    // definitely not silently succeed again.
    const replay = await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email,
        code,
        password: DEFAULT_PASSWORD,
        fullName: 'Consume Test User',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(400);
    expect((replay.body as ApiErrorBody).statusCode).toBe(400);
  });

  it('does not leak account existence via register/complete: existing email + WRONG code -> 400 (same shape as a nonexistent email + wrong code)', async () => {
    const existingEmail = uniqueEmail('enum-existing');
    const nonexistentEmail = uniqueEmail('enum-nonexistent');
    await registerUser(existingEmail);
    const server = httpServer();

    // Fresh OTP request for the already-registered email (register/start
    // always sends one, regardless of whether the account exists).
    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email: existingEmail })
      .expect(204);

    const existingRes = await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email: existingEmail,
        code: '000000', // garbage -- not the code that was actually sent
        password: DEFAULT_PASSWORD,
        fullName: 'Attacker Probe',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(400);

    const nonexistentRes = await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email: nonexistentEmail,
        code: '000000',
        password: DEFAULT_PASSWORD,
        fullName: 'Attacker Probe',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(400);

    // Same status AND same body for both -- an attacker learns nothing
    // about whether `existingEmail` is registered from this response.
    expect((existingRes.body as ApiErrorBody).statusCode).toBe(400);
    expect(existingRes.body).toEqual(nonexistentRes.body);
  });

  it('register/complete with an existing email + the CORRECT code returns 409 (inbox access already proven)', async () => {
    const email = uniqueEmail('enum-conflict');
    await registerUser(email);
    const server = httpServer();

    // A fresh, valid REGISTER code for the already-registered email.
    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email })
      .expect(204);
    const code = lastSentCode(mailerSend);

    const res = await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email,
        code,
        password: DEFAULT_PASSWORD,
        fullName: 'Legit Retry',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);

    // The code must NOT have been consumed by the 409 path -- peek() gates
    // before the existing-user check, verify() (consume) only runs after
    // it, so a legitimate user who mistyped and hit an existing account
    // still has their code available for, e.g., retrying with a different
    // email flow. (Not re-used by this app today, but proves no code was
    // silently burned on a 409.)
    const stillValid = await request(server)
      .post('/api/v1/auth/register/verify')
      .send({ email, code })
      .expect(200);
    expect(stillValid.body).toEqual({ verified: true });
  });

  it('login sets an httpOnly session cookie and GET /me returns the user', async () => {
    const email = uniqueEmail('login-me');
    await registerUser(email);

    const agent = request.agent(httpServer());

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);
    expect((loginRes.body as SessionResponseBody).user.email).toBe(email);
    expect(sessionCookie(loginRes)).toMatch(/HttpOnly/);

    const meRes = await agent.get('/api/v1/auth/me').expect(200);
    const meBody = meRes.body as MeResponseBody;
    expect(meBody.user.email).toBe(email);
    expect(meBody.impersonatedBy).toBeUndefined();
  });

  it('GET /me returns 401 without a session cookie', async () => {
    await request(httpServer()).get('/api/v1/auth/me').expect(401);
  });

  it('GET /me includes phone/dateOfBirth/gender when set on the user', async () => {
    const email = uniqueEmail('me-extra-fields');
    await registerUser(email, DEFAULT_PASSWORD, {
      phone: '+994551234567',
      dateOfBirth: '1990-05-17',
      gender: 'female',
    });

    const agent = request.agent(httpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);

    const meRes = await agent.get('/api/v1/auth/me').expect(200);
    const meBody = meRes.body as {
      user: SessionUser & {
        phone: string | null;
        dateOfBirth: string | null;
        gender: string | null;
      };
    };
    expect(meBody.user.phone).toBe('+994551234567');
    expect(meBody.user.dateOfBirth).toBe('1990-05-17');
    expect(meBody.user.gender).toBe('female');
  });

  it('GET /me returns null phone/dateOfBirth/gender when absent (dateOfBirth/gender are optional at registration)', async () => {
    const email = uniqueEmail('me-null-fields');
    await registerUser(email);

    const agent = request.agent(httpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);

    const meRes = await agent.get('/api/v1/auth/me').expect(200);
    const meBody = meRes.body as {
      user: SessionUser & {
        phone: string | null;
        dateOfBirth: string | null;
        gender: string | null;
      };
    };
    // phone is always collected at registration in this flow, but
    // dateOfBirth/gender are optional and must come back null, not omitted
    // or undefined-serialized-as-missing.
    expect(meBody.user.dateOfBirth).toBeNull();
    expect(meBody.user.gender).toBeNull();
  });

  it('rejects login with the wrong password (401)', async () => {
    const email = uniqueEmail('wrong-pw');
    await registerUser(email, 'CorrectPass1!');

    const res = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPass1!' })
      .expect(401);
    expect((res.body as ApiErrorBody).statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('rememberMe controls session/cookie expiry (~24h without, ~30d with)', async () => {
    const email = uniqueEmail('remember-me');
    await registerUser(email);
    const server = httpServer();

    const shortRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);
    const shortExpires = new Date(
      sessionCookie(shortRes).match(/[Ee]xpires=([^;]+)/)![1],
    ).getTime();
    const shortHours = (shortExpires - Date.now()) / (1000 * 60 * 60);
    expect(shortHours).toBeGreaterThan(23);
    expect(shortHours).toBeLessThan(25);

    const longRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD, rememberMe: true })
      .expect(200);
    const longExpires = new Date(
      sessionCookie(longRes).match(/[Ee]xpires=([^;]+)/)![1],
    ).getTime();
    const longDays = (longExpires - Date.now()) / (1000 * 60 * 60 * 24);
    expect(longDays).toBeGreaterThan(29);
    expect(longDays).toBeLessThan(31);
  });

  it('rejects login for a disabled user (401)', async () => {
    const email = uniqueEmail('disabled');
    await registerUser(email);
    await prisma.user.update({ where: { email }, data: { isDisabled: true } });

    await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(401);
  });

  it('logout revokes the session row and clears the cookie; /me then 401s', async () => {
    const email = uniqueEmail('logout');
    await registerUser(email);
    const agent = request.agent(httpServer());

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);
    const rawToken = sessionCookie(loginRes).split(';')[0].split('=')[1];
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    expect(
      await prisma.session.findUnique({ where: { tokenHash } }),
    ).not.toBeNull();

    const logoutRes = await agent.post('/api/v1/auth/logout').expect(204);
    const clearedCookie = (
      logoutRes.headers['set-cookie'] as unknown as string[]
    ).find((c) => c.startsWith('rezerval_session='))!;
    expect(clearedCookie).toMatch(/rezerval_session=;/);

    expect(
      await prisma.session.findUnique({ where: { tokenHash } }),
    ).toBeNull();

    await agent.get('/api/v1/auth/me').expect(401);
  });

  it('logout requires an active session (401 without one)', async () => {
    await request(httpServer()).post('/api/v1/auth/logout').expect(401);
  });

  it('password reset changes the password: old password fails, new one works', async () => {
    const email = uniqueEmail('pw-reset');
    await registerUser(email, 'OldPass123!');
    const server = httpServer();

    await request(server)
      .post('/api/v1/auth/password-reset/start')
      .send({ email })
      .expect(204);
    const code = lastSentCode(mailerSend);

    await request(server)
      .post('/api/v1/auth/password-reset/complete')
      .send({ email, code, newPassword: 'NewPass456!' })
      .expect(204);

    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'OldPass123!' })
      .expect(401);

    await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password: 'NewPass456!' })
      .expect(200);
  });

  it('admin login requires OTP: no session cookie, sets the pending-2FA redis flag, sends ADMIN_2FA OTP', async () => {
    const res = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@rezerval.az', password: 'admin1234!' })
      .expect(200);

    expect(res.body).toEqual({ requiresOtp: true });
    expect(res.headers['set-cookie']).toBeUndefined();

    const flag = await redis.get('admin2fa:pending:admin@rezerval.az');
    expect(flag).toBe('1');
    const ttl = await redis.ttl('admin2fa:pending:admin@rezerval.az');
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(600);

    expect(mailerSend).toHaveBeenCalledTimes(1);
    expect(mailerSend.mock.calls[0][3].purpose).toBe('ADMIN_2FA');

    // Seeded admin user is permanent -- clean up the OTP row this test
    // created so it doesn't linger/interfere with a later real admin login.
    await prisma.otpCode.deleteMany({ where: { email: 'admin@rezerval.az' } });
  });

  it('normalizes email at every entry point: register with padded/mixed-case email, login with the normalized form', async () => {
    const base = uniqueEmail('normalize');
    const paddedMixedCase = `  ${base.toUpperCase()}  `;
    const server = httpServer();

    await request(server)
      .post('/api/v1/auth/register/start')
      .send({ email: paddedMixedCase })
      .expect(204);
    const code = lastSentCode(mailerSend);

    await request(server)
      .post('/api/v1/auth/register/complete')
      .send({
        email: paddedMixedCase,
        code,
        password: DEFAULT_PASSWORD,
        fullName: 'Normalize Test',
        phone: '+994501234567',
        preferredLanguage: 'az',
      })
      .expect(200);

    const stored = await prisma.user.findUnique({ where: { email: base } });
    expect(stored).not.toBeNull();

    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: base, password: DEFAULT_PASSWORD })
      .expect(200);

    // ...and the reverse: logging in with padded/mixed-case also normalizes.
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: paddedMixedCase, password: DEFAULT_PASSWORD })
      .expect(200);
  });

  it('PATCH /users/me/language updates the preferred language for the logged-in user', async () => {
    const email = uniqueEmail('lang');
    await registerUser(email);
    const agent = request.agent(httpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);

    await agent
      .patch('/api/v1/users/me/language')
      .send({ preferredLanguage: 'ru' })
      .expect(204);

    const user = await prisma.user.findUnique({ where: { email } });
    expect(user!.preferredLanguage).toBe('ru');
  });

  it('PATCH /users/me/language requires authentication (401 without a session)', async () => {
    await request(httpServer())
      .patch('/api/v1/users/me/language')
      .send({ preferredLanguage: 'en' })
      .expect(401);
  });

  it('PATCH /users/me/language rejects an invalid locale (400)', async () => {
    const email = uniqueEmail('lang-invalid');
    await registerUser(email);
    const agent = request.agent(httpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email, password: DEFAULT_PASSWORD })
      .expect(200);

    const res = await agent
      .patch('/api/v1/users/me/language')
      .send({ preferredLanguage: 'fr' })
      .expect(400);
    expect((res.body as ApiErrorBody).statusCode).toBe(400);
  });
});
