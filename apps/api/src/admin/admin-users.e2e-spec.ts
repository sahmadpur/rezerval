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
import { SessionService } from '../auth/session.service';

const ADMIN_EMAIL = 'admin@rezerval.az';
const ADMIN_PASSWORD = 'admin1234!';
const TEST_EMAIL_DOMAIN = 'admin-users-e2e-test.rezerval.az';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;
type MeResponseBody = { user: SessionUser; impersonatedBy?: string };
type AdminUserResponseBody = {
  user: SessionUser & { phone: string | null; isDisabled: boolean };
};
type ImpersonateResponseBody = { user: SessionUser; impersonatedBy: string };
type ListAdminUsersResponseBody = {
  items: (SessionUser & { phone: string | null; isDisabled: boolean })[];
  page: number;
  pageSize: number;
  total: number;
};
type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

function lastSentCode(mailerSend: MailerSendMock): string {
  const calls = mailerSend.mock.calls;
  const params = calls[calls.length - 1][3];
  return params.code as string;
}

describe('Admin users + impersonation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;
  let sessionService: SessionService;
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
    sessionService = moduleRef.get(SessionService);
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
    await prisma.session.deleteMany({
      where: {
        OR: [
          { userId: adminUserId, createdAt: { gte: testStartedAt } },
          { user: { email: { contains: TEST_EMAIL_DOMAIN } } },
        ],
      },
    });
    await prisma.auditLog.deleteMany({
      where: { actorId: adminUserId, createdAt: { gte: testStartedAt } },
    });
    await prisma.otpCode.deleteMany({
      where: {
        OR: [
          { email: ADMIN_EMAIL, createdAt: { gte: testStartedAt } },
          { email: { contains: TEST_EMAIL_DOMAIN } },
        ],
      },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await redis.del(`admin2fa:pending:${ADMIN_EMAIL}`);
    await app.close();
  });

  /** Full password+OTP admin login; returns an authenticated supertest agent. */
  async function adminAgent(): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(httpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .expect(200);
    const code = lastSentCode(mailerSend);
    await agent
      .post('/api/v1/auth/login/admin-otp')
      .send({ email: ADMIN_EMAIL, code })
      .expect(200);
    return agent;
  }

  // -- POST /admin/users -----------------------------------------------------

  it('creates a user via POST /admin/users and audits admin.user.create', async () => {
    const agent = await adminAgent();
    const email = uniqueEmail('create');

    const res = await agent
      .post('/api/v1/admin/users')
      .send({
        email,
        fullName: 'Created By Admin',
        roles: ['CUSTOMER'],
        phone: '+994501234567',
        preferredLanguage: 'ru',
      })
      .expect(201);

    expect((res.body as AdminUserResponseBody).user).toMatchObject({
      email,
      fullName: 'Created By Admin',
      roles: ['CUSTOMER'],
      preferredLanguage: 'ru',
    });

    const stored = await prisma.user.findUnique({ where: { email } });
    expect(stored).not.toBeNull();
    expect(stored!.passwordHash).toBeNull();

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.user.create', targetId: stored!.id },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].actorId).toBe(adminUserId);
  });

  it('creates a second ADMIN via POST /admin/users -- the only way to create admins', async () => {
    const agent = await adminAgent();
    const email = uniqueEmail('second-admin');

    const res = await agent
      .post('/api/v1/admin/users')
      .send({
        email,
        fullName: 'Second Admin',
        roles: ['ADMIN'],
        password: 'SecondAdmin123!',
      })
      .expect(201);

    expect((res.body as AdminUserResponseBody).user.roles).toEqual(['ADMIN']);

    const stored = await prisma.user.findUnique({ where: { email } });
    expect(stored!.roles).toEqual(['ADMIN']);
    expect(stored!.passwordHash).not.toBeNull();
  });

  it('rejects POST /admin/users for a non-admin session (403) and for no session (401)', async () => {
    await request(httpServer())
      .post('/api/v1/admin/users')
      .send({
        email: uniqueEmail('nosession'),
        fullName: 'X',
        roles: ['CUSTOMER'],
      })
      .expect(401);

    // A plain customer session (created directly, no admin) -- not an admin.
    const email = uniqueEmail('plain-customer');
    const adminAgentForSetup = await adminAgent();
    await adminAgentForSetup
      .post('/api/v1/admin/users')
      .send({
        email,
        fullName: 'Plain Customer',
        roles: ['CUSTOMER'],
        password: 'PlainCustomer1!',
      })
      .expect(201);

    const customerAgent = request.agent(httpServer());
    await customerAgent
      .post('/api/v1/auth/login')
      .send({ email, password: 'PlainCustomer1!' })
      .expect(200);

    const res = await customerAgent
      .post('/api/v1/admin/users')
      .send({
        email: uniqueEmail('blocked'),
        fullName: 'X',
        roles: ['CUSTOMER'],
      })
      .expect(403);
    expect((res.body as ApiErrorBody).statusCode).toBe(403);
  });

  // -- GET /admin/users -------------------------------------------------------

  it('GET /admin/users paginates and filters by query (email/fullName substring) and role', async () => {
    const agent = await adminAgent();
    const marker = `findme-${Date.now()}`;
    const email = `${marker}@${TEST_EMAIL_DOMAIN}`;

    await agent
      .post('/api/v1/admin/users')
      .send({
        email,
        fullName: `Findable ${marker}`,
        roles: ['BUSINESS_OWNER'],
      })
      .expect(201);

    const byQuery = await agent
      .get('/api/v1/admin/users')
      .query({ query: marker })
      .expect(200);
    const byQueryBody = byQuery.body as ListAdminUsersResponseBody;
    expect(byQueryBody.items).toHaveLength(1);
    expect(byQueryBody.items[0].email).toBe(email);
    expect(byQueryBody.pageSize).toBe(20);

    const byRole = await agent
      .get('/api/v1/admin/users')
      .query({ query: marker, role: 'BUSINESS_OWNER' })
      .expect(200);
    expect((byRole.body as ListAdminUsersResponseBody).items).toHaveLength(1);

    const byWrongRole = await agent
      .get('/api/v1/admin/users')
      .query({ query: marker, role: 'ADMIN' })
      .expect(200);
    expect((byWrongRole.body as ListAdminUsersResponseBody).items).toHaveLength(
      0,
    );
  });

  // -- PATCH /admin/users/:id --------------------------------------------------

  it('PATCH /admin/users/:id edits fullName/phone/roles/preferredLanguage and audits admin.user.update', async () => {
    const agent = await adminAgent();
    const email = uniqueEmail('edit');
    const createRes = await agent
      .post('/api/v1/admin/users')
      .send({ email, fullName: 'Before Edit', roles: ['CUSTOMER'] })
      .expect(201);
    const userId = (createRes.body as AdminUserResponseBody).user.id;

    await agent
      .patch(`/api/v1/admin/users/${userId}`)
      .send({
        fullName: 'After Edit',
        phone: '+994557654321',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: 'en',
      })
      .expect(200);

    const stored = await prisma.user.findUnique({ where: { id: userId } });
    expect(stored).toMatchObject({
      fullName: 'After Edit',
      phone: '+994557654321',
      roles: ['BUSINESS_OWNER'],
      preferredLanguage: 'en',
    });

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.user.update', targetId: userId },
    });
    expect(auditRows.length).toBeGreaterThanOrEqual(1);
  });

  it('PATCH /admin/users/:id returns 404 for a non-existent user', async () => {
    const agent = await adminAgent();
    const res = await agent
      .patch('/api/v1/admin/users/does-not-exist')
      .send({ fullName: 'Ghost' })
      .expect(404);
    expect((res.body as ApiErrorBody).statusCode).toBe(404);
  });

  it('disabling a user (PATCH isDisabled: true) kills their active session and audits admin.user.disable', async () => {
    const agent = await adminAgent();
    const email = uniqueEmail('disable');
    const password = 'DisableMe123!';
    const createRes = await agent
      .post('/api/v1/admin/users')
      .send({
        email,
        fullName: 'To Be Disabled',
        roles: ['CUSTOMER'],
        password,
      })
      .expect(201);
    const userId = (createRes.body as AdminUserResponseBody).user.id;

    const targetAgent = request.agent(httpServer());
    await targetAgent
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    await targetAgent.get('/api/v1/auth/me').expect(200);

    await agent
      .patch(`/api/v1/admin/users/${userId}`)
      .send({ isDisabled: true })
      .expect(200);

    await targetAgent.get('/api/v1/auth/me').expect(401);

    const stored = await prisma.user.findUnique({ where: { id: userId } });
    expect(stored!.isDisabled).toBe(true);
    expect(await prisma.session.count({ where: { userId } })).toBe(0);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.user.disable', targetId: userId },
    });
    expect(auditRows).toHaveLength(1);
  });

  // -- Impersonation ------------------------------------------------------------

  it('impersonation swaps /me identity, includes impersonatedBy, and 403s on /admin/users; exit restores the admin', async () => {
    const agent = await adminAgent();
    const email = uniqueEmail('impersonate-target');
    const createRes = await agent
      .post('/api/v1/admin/users')
      .send({ email, fullName: 'Impersonate Target', roles: ['CUSTOMER'] })
      .expect(201);
    const targetId = (createRes.body as AdminUserResponseBody).user.id;

    const meBeforeRes = await agent.get('/api/v1/auth/me').expect(200);
    expect((meBeforeRes.body as MeResponseBody).user.email).toBe(ADMIN_EMAIL);

    const impersonateRes = await agent
      .post(`/api/v1/admin/impersonate/${targetId}`)
      .expect(200);
    const impersonateBody = impersonateRes.body as ImpersonateResponseBody;
    expect(impersonateBody.user.email).toBe(email);
    expect(impersonateBody.impersonatedBy).toBe(adminUserId);

    // The agent's cookie jar now holds the impersonated session.
    const meDuring = await agent.get('/api/v1/auth/me').expect(200);
    const meDuringBody = meDuring.body as MeResponseBody;
    expect(meDuringBody.user.email).toBe(email);
    expect(meDuringBody.impersonatedBy).toBe(adminUserId);

    await agent.get('/api/v1/admin/users').expect(403);

    const auditStart = await prisma.auditLog.findMany({
      where: { action: 'admin.impersonate.start', targetId },
    });
    expect(auditStart).toHaveLength(1);
    expect(auditStart[0].actorId).toBe(adminUserId);

    const exitRes = await agent
      .post('/api/v1/admin/impersonate/exit')
      .expect(200);
    expect((exitRes.body as MeResponseBody).user.email).toBe(ADMIN_EMAIL);

    const meAfter = await agent.get('/api/v1/auth/me').expect(200);
    const meAfterBody = meAfter.body as MeResponseBody;
    expect(meAfterBody.user.email).toBe(ADMIN_EMAIL);
    expect(meAfterBody.impersonatedBy).toBeUndefined();

    // Back to full admin access.
    await agent.get('/api/v1/admin/users').expect(200);

    const auditExit = await prisma.auditLog.findMany({
      where: { action: 'admin.impersonate.exit', actorId: adminUserId },
    });
    expect(auditExit.length).toBeGreaterThanOrEqual(1);
  });

  it('cannot impersonate another ADMIN (403)', async () => {
    const agent = await adminAgent();
    const email = uniqueEmail('other-admin');
    const createRes = await agent
      .post('/api/v1/admin/users')
      .send({ email, fullName: 'Other Admin', roles: ['ADMIN'] })
      .expect(201);
    const otherAdminId = (createRes.body as AdminUserResponseBody).user.id;

    const res = await agent
      .post(`/api/v1/admin/impersonate/${otherAdminId}`)
      .expect(403);
    expect((res.body as ApiErrorBody).statusCode).toBe(403);
  });

  it('POST /admin/impersonate/exit requires an impersonated session (400 when not impersonating)', async () => {
    const agent = await adminAgent();
    const res = await agent.post('/api/v1/admin/impersonate/exit').expect(400);
    expect((res.body as ApiErrorBody).statusCode).toBe(400);
  });

  it('belt-and-braces: any session with impersonatedByAdminId set is denied on /admin/* even if its user has ADMIN role', async () => {
    // Impersonating an admin is forbidden via the API, but the guard must
    // still reject an impersonated+ADMIN session at the HTTP layer -- construct
    // one directly via SessionService to prove the guard (not just RolesGuard
    // rejecting a non-admin) is what's enforcing this.
    const { token } = await sessionService.issue(
      adminUserId,
      false,
      'some-other-admin-id',
    );

    try {
      await request(httpServer())
        .get('/api/v1/admin/users')
        .set('Cookie', `rezerval_session=${token}`)
        .expect(403);
    } finally {
      await sessionService.revoke(token);
    }
  });
});
