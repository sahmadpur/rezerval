import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { addMonths } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
import request from 'supertest';
import type Redis from 'ioredis';
import { AppModule } from '../app.module';
import { REDIS_CLIENT } from '../core/redis.module';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import type { AdminStatsDto } from './admin-stats.service';
import type { AdminAuditListResult } from './admin-audit.service';

const ADMIN_EMAIL = 'admin@rezerval.az';
const ADMIN_PASSWORD = 'admin1234!';
const TEST_PREFIX = 'admin-stats-e2e';
const TIME_ZONE = 'Asia/Baku';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;
type ApiErrorBody = { statusCode: number; error: string; message: string };

function currentBakuMonth(): string {
  const zoned = toZonedTime(new Date(), TIME_ZONE);
  return `${zoned.getFullYear()}-${String(zoned.getMonth() + 1).padStart(2, '0')}`;
}

describe('Admin stats + audit (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let mailerSend: MailerSendMock;
  let testStartedAt: Date;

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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(REDIS_CLIENT);
    mailerSend = send;
  });

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  beforeEach(async () => {
    await redis.flushall();
    mailerSend.mockClear();
  });

  afterAll(async () => {
    const businesses = await prisma.business.findMany({
      where: { slug: { startsWith: TEST_PREFIX } },
      select: { id: true, ownerId: true, subscription: { select: { id: true } } },
    });
    const subIds = businesses
      .map((b) => b.subscription?.id)
      .filter((id): id is string => Boolean(id));
    if (subIds.length > 0) {
      await prisma.invoice.deleteMany({ where: { subscriptionId: { in: subIds } } });
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businesses.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businesses.map((b) => b.id) } } });
      await prisma.user.deleteMany({ where: { id: { in: businesses.map((b) => b.ownerId) } } });
    }
    await prisma.auditLog.deleteMany({
      where: { targetType: 'AdminStatsE2eMarker', createdAt: { gte: testStartedAt } },
    });
    await app.close();
  });

  function lastSentCode(): string {
    const calls = mailerSend.mock.calls;
    return calls[calls.length - 1][3].code as string;
  }

  async function adminAgent(): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(httpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .expect(200);
    const code = lastSentCode();
    await agent
      .post('/api/v1/auth/login/admin-otp')
      .send({ email: ADMIN_EMAIL, code })
      .expect(200);
    return agent;
  }

  // -- GET /admin/stats --------------------------------------------------------

  it('rejects GET /admin/stats for no session (401) and a non-admin session (403)', async () => {
    await request(httpServer()).get('/api/v1/admin/stats').expect(401);

    const email = `${TEST_PREFIX}-customer-${Date.now()}@rezerval.az`;
    const admin = await adminAgent();
    await admin
      .post('/api/v1/admin/users')
      .send({ email, fullName: 'Plain Customer', roles: ['CUSTOMER'], password: 'PlainCustomer1!' })
      .expect(201);

    const customerAgent = request.agent(httpServer());
    await customerAgent.post('/api/v1/auth/login').send({ email, password: 'PlainCustomer1!' }).expect(200);

    const res = await customerAgent.get('/api/v1/admin/stats').expect(403);
    expect((res.body as ApiErrorBody).statusCode).toBe(403);

    await prisma.user.deleteMany({ where: { email } });
  });

  it('GET /admin/stats defaults to the current Asia/Baku month and returns the full contract shape', async () => {
    const agent = await adminAgent();
    const res = await agent.get('/api/v1/admin/stats').expect(200);
    const body = res.body as AdminStatsDto;

    expect(body.month).toBe(currentBakuMonth());
    expect(Object.keys(body.businessesByStatus).sort()).toEqual(['ACTIVE', 'DISABLED', 'READ_ONLY']);
    expect(Object.keys(body.businessesByPlan).sort()).toEqual(['PREMIUM', 'STANDARD']);
    expect(Object.keys(body.invoiceStatusBreakdown).sort()).toEqual([
      'FREE_PERIOD',
      'OVERDUE',
      'PAID',
      'UNPAID',
      'VOID',
    ]);
    expect(typeof body.mrr).toBe('string');
    expect(body.mrr).toMatch(/^\d+\.\d{2}$/);
    expect(typeof body.churn).toBe('number');
  });

  it('GET /admin/stats?month=YYYY-MM honors an explicit month and rejects a malformed one', async () => {
    const agent = await adminAgent();
    const explicit = await agent.get('/api/v1/admin/stats').query({ month: '2030-02' }).expect(200);
    expect((explicit.body as AdminStatsDto).month).toBe('2030-02');

    const bad = await agent.get('/api/v1/admin/stats').query({ month: 'bogus' }).expect(400);
    expect((bad.body as ApiErrorBody).statusCode).toBe(400);
  });

  // -- GET /admin/audit ---------------------------------------------------------

  it('rejects GET /admin/audit for no session (401)', async () => {
    await request(httpServer()).get('/api/v1/admin/audit').expect(401);
  });

  it('GET /admin/audit paginates (50/page), and filters by action prefix and actor', async () => {
    const agent = await adminAgent();
    const marker = `${TEST_PREFIX}-${Date.now()}`;
    const email = `${marker}@rezerval.az`;

    // Generates an `admin.user.create` audit row actor-attributable to the
    // seeded admin, with a discoverable target we don't otherwise depend on.
    await agent
      .post('/api/v1/admin/users')
      .send({ email, fullName: marker, roles: ['CUSTOMER'] })
      .expect(201);

    const byAction = await agent
      .get('/api/v1/admin/audit')
      .query({ action: 'admin.user.create' })
      .expect(200);
    const byActionBody = byAction.body as AdminAuditListResult;
    expect(byActionBody.pageSize).toBe(50);
    expect(byActionBody.items.length).toBeGreaterThan(0);
    expect(byActionBody.items.every((i) => i.action.startsWith('admin.user.create'))).toBe(true);
    const created = byActionBody.items.find((i) => i.actorEmail === ADMIN_EMAIL);
    expect(created).toBeDefined();

    const byActor = await agent
      .get('/api/v1/admin/audit')
      .query({ actor: ADMIN_EMAIL, action: 'admin.user.create' })
      .expect(200);
    expect(
      (byActor.body as AdminAuditListResult).items.every((i) => i.actorEmail === ADMIN_EMAIL),
    ).toBe(true);

    const noMatch = await agent
      .get('/api/v1/admin/audit')
      .query({ action: 'no.such.action.prefix' })
      .expect(200);
    expect((noMatch.body as AdminAuditListResult).items).toHaveLength(0);

    await prisma.user.deleteMany({ where: { email } });
  });
});
