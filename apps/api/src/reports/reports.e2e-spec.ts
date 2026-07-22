import type { Server } from 'http';
import { promises as fs } from 'fs';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { Plan, SubscriptionStatus } from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../core/prisma.service';
import { SessionService } from '../auth/session.service';
import { MailerService } from '../notifications/mailer.service';

const TEST_PREFIX = 'reports-e2e-test';

type ApiErrorBody = { statusCode: number; error: string; message: string };
type EnqueueResponseBody = { jobId: string };
type JobStatusResponseBody = {
  status: 'pending' | 'done' | 'failed';
  downloadUrl?: string;
};

describe('Reports (Excel + PDF, e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sessionService: SessionService;
  let counter = 0;
  const createdBusinessIds: string[] = [];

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
    sessionService = moduleRef.get(SessionService);

    await purgeTestData();
  }, 30000);

  afterAll(async () => {
    await purgeTestData();
    await Promise.all(
      createdBusinessIds.map((id) =>
        fs.rm(`storage/reports/${id}`, { recursive: true, force: true }),
      ),
    );
    await app.close();
  }, 30000);

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  async function purgeTestData(): Promise<void> {
    const businesses = await prisma.business.findMany({
      where: { slug: { startsWith: TEST_PREFIX } },
      select: {
        id: true,
        ownerId: true,
        subscription: { select: { id: true } },
      },
    });
    const subIds = businesses
      .map((b) => b.subscription?.id)
      .filter((id): id is string => Boolean(id));
    const businessIds = businesses.map((b) => b.id);
    const ownerIds = businesses.map((b) => b.ownerId);

    if (businessIds.length > 0) {
      await prisma.booking.deleteMany({
        where: { businessId: { in: businessIds } },
      });
      await prisma.staffMember.deleteMany({
        where: { businessId: { in: businessIds } },
      });
      await prisma.service.deleteMany({
        where: { businessId: { in: businessIds } },
      });
    }
    if (subIds.length > 0) {
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  async function createOwnerWithBusiness(
    plan: Plan,
    status: SubscriptionStatus = 'ACTIVE',
  ) {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Reports E2E Owner',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: 'az',
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Reports E2E Business',
        legalName: 'Reports E2E Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Reports E2E Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });
    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan,
        trialEndsAt: new Date('2099-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status,
        currentPeriodEnd: new Date('2099-02-01T00:00:00Z'),
      },
    });

    const service = await prisma.service.create({
      data: {
        businessId: business.id,
        nameAz: 'Saç kəsimi',
        durationMin: 30,
        priceAzn: '25.00',
      },
    });
    await prisma.booking.create({
      data: {
        businessId: business.id,
        serviceId: service.id,
        startsAt: new Date('2026-01-10T06:00:00.000Z'),
        endsAt: new Date('2026-01-10T06:30:00.000Z'),
        status: 'COMPLETED',
        priceAzn: '25.00',
        walkInName: 'Walk-in Customer',
        walkInPhone: '+994551112233',
      },
    });

    const { token } = await sessionService.issue(owner.id, false);
    createdBusinessIds.push(business.id);

    return { owner, business, subscription, token };
  }

  function cookieFor(token: string): string {
    return `rezerval_session=${token}`;
  }

  async function waitForJobDone(
    token: string,
    jobId: string,
    timeoutMs = 25000,
  ): Promise<JobStatusResponseBody> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const res = await request(httpServer())
        .get(`/api/v1/reports/jobs/${jobId}`)
        .set('Cookie', cookieFor(token))
        .expect(200);
      const body = res.body as JobStatusResponseBody;
      if (body.status !== 'pending') return body;
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for report job ${jobId} to finish`);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }

  describe('PremiumGuard enforcement', () => {
    it('rejects POST /reports/excel with 403 PREMIUM_REQUIRED for a STANDARD-plan business', async () => {
      const owner = await createOwnerWithBusiness('STANDARD');
      const res = await request(httpServer())
        .post('/api/v1/reports/excel')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(403);
      expect((res.body as ApiErrorBody).error).toBe('PREMIUM_REQUIRED');
    });

    it('rejects POST /reports/pdf with 403 PREMIUM_REQUIRED for a STANDARD-plan business', async () => {
      const owner = await createOwnerWithBusiness('STANDARD');
      const res = await request(httpServer())
        .post('/api/v1/reports/pdf')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(403);
      expect((res.body as ApiErrorBody).error).toBe('PREMIUM_REQUIRED');
    });

    it('allows a TRIAL-status business whose plan is PREMIUM', async () => {
      const owner = await createOwnerWithBusiness('PREMIUM', 'TRIAL');
      const res = await request(httpServer())
        .post('/api/v1/reports/excel')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(200);
      expect((res.body as EnqueueResponseBody).jobId).toBeTruthy();
    });

    it('returns 401 with no session', async () => {
      await request(httpServer())
        .post('/api/v1/reports/excel')
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(401);
    });

    it('rejects an invalid date range with 400', async () => {
      const owner = await createOwnerWithBusiness('PREMIUM');
      const res = await request(httpServer())
        .post('/api/v1/reports/excel')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: 'not-a-date', to: '2026-01-31' })
        .expect(400);
      expect((res.body as ApiErrorBody).statusCode).toBe(400);
    });
  });

  describe('Excel report job: enqueue -> pending -> done -> download', () => {
    it('produces a downloadable, non-empty .xlsx file', async () => {
      const owner = await createOwnerWithBusiness('PREMIUM');

      const enqueueRes = await request(httpServer())
        .post('/api/v1/reports/excel')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(200);
      const { jobId } = enqueueRes.body as EnqueueResponseBody;
      expect(jobId).toBeTruthy();

      const finalStatus = await waitForJobDone(owner.token, jobId);
      expect(finalStatus.status).toBe('done');
      expect(finalStatus.downloadUrl).toMatch(
        /^\/api\/v1\/reports\/download\//,
      );

      const downloadRes = await request(httpServer())
        .get(finalStatus.downloadUrl!)
        .set('Cookie', cookieFor(owner.token))
        .expect(200);
      expect(downloadRes.headers['content-type']).toContain(
        'spreadsheetml.sheet',
      );
      expect(
        Buffer.isBuffer(downloadRes.body)
          ? downloadRes.body.length
          : downloadRes.text.length,
      ).toBeGreaterThan(0);
    }, 30000);
  });

  describe('PDF report job: enqueue -> pending -> done -> download', () => {
    it('produces a downloadable, non-empty .pdf file', async () => {
      const owner = await createOwnerWithBusiness('PREMIUM');

      const enqueueRes = await request(httpServer())
        .post('/api/v1/reports/pdf')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(200);
      const { jobId } = enqueueRes.body as EnqueueResponseBody;

      const finalStatus = await waitForJobDone(owner.token, jobId);
      expect(finalStatus.status).toBe('done');
      expect(finalStatus.downloadUrl).toBeTruthy();

      const downloadRes = await request(httpServer())
        .get(finalStatus.downloadUrl!)
        .set('Cookie', cookieFor(owner.token))
        .expect(200);
      expect(downloadRes.headers['content-type']).toContain('application/pdf');
      const body: Buffer = Buffer.isBuffer(downloadRes.body)
        ? downloadRes.body
        : Buffer.from(downloadRes.text);
      expect(body.length).toBeGreaterThan(0);
      expect(body.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    }, 30000);

    it("returns 403 when a different owner tries to download this business's report", async () => {
      const owner = await createOwnerWithBusiness('PREMIUM');
      const stranger = await createOwnerWithBusiness('PREMIUM');

      const enqueueRes = await request(httpServer())
        .post('/api/v1/reports/pdf')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(200);
      const { jobId } = enqueueRes.body as EnqueueResponseBody;
      const finalStatus = await waitForJobDone(owner.token, jobId);
      const downloadPath = finalStatus.downloadUrl!;

      const res = await request(httpServer())
        .get(downloadPath)
        .set('Cookie', cookieFor(stranger.token))
        .expect(403);
      expect((res.body as ApiErrorBody).statusCode).toBe(403);
    }, 30000);
  });

  describe('GET /reports/jobs/:id', () => {
    it('returns 404 for an unknown job id', async () => {
      const owner = await createOwnerWithBusiness('PREMIUM');
      const res = await request(httpServer())
        .get('/api/v1/reports/jobs/does-not-exist')
        .set('Cookie', cookieFor(owner.token))
        .expect(404);
      expect((res.body as ApiErrorBody).statusCode).toBe(404);
    });

    it("returns 404 for another business's job id (job ownership is checked, not just business existence)", async () => {
      const owner = await createOwnerWithBusiness('PREMIUM');
      const stranger = await createOwnerWithBusiness('PREMIUM');

      const enqueueRes = await request(httpServer())
        .post('/api/v1/reports/excel')
        .set('Cookie', cookieFor(owner.token))
        .send({ from: '2026-01-01', to: '2026-01-31' })
        .expect(200);
      const { jobId } = enqueueRes.body as EnqueueResponseBody;

      const res = await request(httpServer())
        .get(`/api/v1/reports/jobs/${jobId}`)
        .set('Cookie', cookieFor(stranger.token))
        .expect(404);
      expect((res.body as ApiErrorBody).statusCode).toBe(404);
    });
  });
});
