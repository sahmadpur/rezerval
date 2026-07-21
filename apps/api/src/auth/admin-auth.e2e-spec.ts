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

/**
 * The seeded admin account (see `prisma/seed.ts`) -- permanent in the shared
 * dev DB, never deleted/disabled by this spec. Every Session/OtpCode/AuditLog
 * row *this spec* creates for it is cleaned up in `afterAll`, scoped to rows
 * created after `testStartedAt` so a concurrently-running admin login
 * elsewhere isn't clobbered.
 */
const ADMIN_EMAIL = 'admin@rezerval.az';
const ADMIN_PASSWORD = 'admin1234!';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;

type SessionResponseBody = { user: SessionUser };
type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};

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

describe('Admin 2FA login (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;
  let testStartedAt: Date;
  let adminUserId: string;

  beforeAll(async () => {
    testStartedAt = new Date();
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

    const admin = await prisma.user.findUniqueOrThrow({
      where: { email: ADMIN_EMAIL },
    });
    adminUserId = admin.id;
  });

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  beforeEach(async () => {
    await redis.flushall();
    mailerSend.mockClear();
  });

  afterAll(async () => {
    // Scoped cleanup: only rows created by this spec, never the seeded
    // admin User row itself.
    await prisma.session.deleteMany({
      where: { userId: adminUserId, createdAt: { gte: testStartedAt } },
    });
    await prisma.otpCode.deleteMany({
      where: { email: ADMIN_EMAIL, createdAt: { gte: testStartedAt } },
    });
    await prisma.auditLog.deleteMany({
      where: { actorId: adminUserId, createdAt: { gte: testStartedAt } },
    });
    await redis.del(`admin2fa:pending:${ADMIN_EMAIL}`);
    await app.close();
  });

  /** Runs the password step; returns the OTP code the (mocked) mailer sent. */
  async function passwordStep(): Promise<string> {
    const res = await request(httpServer())
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .expect(200);
    expect(res.body).toEqual({ requiresOtp: true });
    expect(res.headers['set-cookie']).toBeUndefined();
    return lastSentCode(mailerSend);
  }

  it('full flow: password login -> requiresOtp -> admin-otp completes -> cookie works on /admin/users', async () => {
    const code = await passwordStep();

    const flagBefore = await redis.get(`admin2fa:pending:${ADMIN_EMAIL}`);
    expect(flagBefore).toBe('1');

    const otpRes = await request(httpServer())
      .post('/api/v1/auth/login/admin-otp')
      .send({ email: ADMIN_EMAIL, code })
      .expect(200);

    const body = otpRes.body as SessionResponseBody;
    expect(body.user.email).toBe(ADMIN_EMAIL);
    expect(body.user.roles).toContain('ADMIN');

    const cookie = sessionCookie(otpRes);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/i);

    // Single-use: the pending flag is gone after a successful completion.
    const flagAfter = await redis.get(`admin2fa:pending:${ADMIN_EMAIL}`);
    expect(flagAfter).toBeNull();

    // The cookie authenticates against a protected /admin/* route.
    const rawToken = cookie.split(';')[0].split('=')[1];
    await request(httpServer())
      .get('/api/v1/admin/users')
      .set('Cookie', `rezerval_session=${rawToken}`)
      .expect(200);

    const auditRows = await prisma.auditLog.findMany({
      where: { actorId: adminUserId, action: 'auth.admin_login' },
    });
    expect(auditRows.length).toBeGreaterThanOrEqual(1);
  });

  it('POST /auth/login/admin-otp without a pending flag returns 401', async () => {
    // No password step first -- no `admin2fa:pending:` flag exists.
    const res = await request(httpServer())
      .post('/api/v1/auth/login/admin-otp')
      .send({ email: ADMIN_EMAIL, code: '123456' })
      .expect(401);
    expect((res.body as ApiErrorBody).statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('POST /auth/login/admin-otp with a wrong code returns 401 and does not consume the pending flag', async () => {
    await passwordStep();

    await request(httpServer())
      .post('/api/v1/auth/login/admin-otp')
      .send({ email: ADMIN_EMAIL, code: '000000' })
      .expect(401);

    // Flag survives a wrong guess -- a retry with the real code still works.
    const flag = await redis.get(`admin2fa:pending:${ADMIN_EMAIL}`);
    expect(flag).toBe('1');
  });

  it('admin session is always 24h, even if a rememberMe flag is (incorrectly) sent', async () => {
    const code = await passwordStep();

    const res = await request(httpServer())
      .post('/api/v1/auth/login/admin-otp')
      // `rememberMe` isn't part of this endpoint's contract -- must be a no-op.
      .send({ email: ADMIN_EMAIL, code, rememberMe: true })
      .expect(200);

    const cookie = sessionCookie(res);
    const expires = new Date(cookie.match(/[Ee]xpires=([^;]+)/)![1]).getTime();
    const hours = (expires - Date.now()) / (1000 * 60 * 60);
    expect(hours).toBeGreaterThan(23);
    expect(hours).toBeLessThan(25);
  });
});
