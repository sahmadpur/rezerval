import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { Business, Subscription, User } from '@prisma/client';
import { BusinessStatus, SubscriptionStatus } from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../core/prisma.service';
import { REDIS_CLIENT } from '../core/redis.module';
import type Redis from 'ioredis';

const TEST_EMAIL_DOMAIN = 'test-support-e2e.rezerval.az';
const TEST_PREFIX = 'test-support-e2e-test';

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_EMAIL_DOMAIN}`;
}

/**
 * Exercises the real, non-mocked `TestSupportController` end to end:
 * - `GET /test/last-otp` reads back a real `MailerService.send` recording
 *   (proving `MailerService`'s optional `TEST_MAIL_RECORDER` hook actually
 *   fires and the code round-trips through registration).
 * - `POST /test/advance-invoicing` drives the real `InvoicingService`.
 *
 * Deliberately does NOT `.overrideProvider(MailerService)` (unlike most
 * other `*.e2e-spec.ts` files) -- the whole point is to exercise the real
 * mailer's log-only-transport + test-mail-recorder path, which only works
 * with the real service wired up.
 *
 * Since Jest sets `NODE_ENV=test` for the whole run, `TestSupportModule`
 * is mounted here the same way it is for every other e2e spec -- see
 * `test-support-mounting.e2e-spec.ts` for the "absent when disabled" proof.
 */
describe('TestSupportController (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();

    prisma = moduleRef.get(PrismaService);
    redis = moduleRef.get(REDIS_CLIENT);
  });

  afterAll(async () => {
    await purgeAuthTestData();
    await purgeBillingTestData();
    await app.close();
  });

  function httpServer(): Server {
    return app.getHttpServer() as Server;
  }

  async function purgeAuthTestData(): Promise<void> {
    await prisma.session.deleteMany({
      where: { user: { email: { contains: TEST_EMAIL_DOMAIN } } },
    });
    await prisma.otpCode.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_EMAIL_DOMAIN } },
    });
  }

  async function purgeBillingTestData(): Promise<void> {
    const businesses = await prisma.business.findMany({
      where: { slug: { startsWith: TEST_PREFIX } },
      select: { id: true, ownerId: true, subscription: { select: { id: true } } },
    });
    const subIds = businesses
      .map((b) => b.subscription?.id)
      .filter((id): id is string => Boolean(id));
    const businessIds = businesses.map((b) => b.id);
    const ownerIds = businesses.map((b) => b.ownerId);

    if (subIds.length > 0) {
      const invoices = await prisma.invoice.findMany({
        where: { subscriptionId: { in: subIds } },
        select: { id: true },
      });
      const invoiceIds = invoices.map((i) => i.id);
      if (invoiceIds.length > 0) {
        await prisma.notification.deleteMany({
          where: { relatedInvoiceId: { in: invoiceIds } },
        });
      }
      await prisma.invoice.deleteMany({ where: { subscriptionId: { in: subIds } } });
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  async function createBillingFixture(): Promise<{
    owner: User;
    business: Business;
    subscription: Subscription;
  }> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Test Support E2E Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Test Support E2E Business',
        legalName: 'Test Support E2E Business MMC',
        voen: '1112223335',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Test Support E2E Owner',
        phone: '+994501112234',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 2',
        status: BusinessStatus.ACTIVE,
      },
    });

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        // Far in the future: whatever date this test picks for
        // `simulatedDateIso` should always land inside the trial window.
        trialEndsAt: new Date('2099-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: SubscriptionStatus.TRIAL,
        currentPeriodEnd: new Date('2099-01-01T00:00:00Z'),
      },
    });

    return { owner, business, subscription };
  }

  describe('GET /test/last-otp', () => {
    it('requires an email query parameter', async () => {
      await request(httpServer()).get('/api/v1/test/last-otp').expect(400);
    });

    it('404s when no OTP mail has been recorded for the address', async () => {
      await request(httpServer())
        .get('/api/v1/test/last-otp')
        .query({ email: uniqueEmail('never-registered') })
        .expect(404);
    });

    it('returns the real OTP code sent by register/start, and it verifies', async () => {
      const email = uniqueEmail('otp-roundtrip');

      await request(httpServer())
        .post('/api/v1/auth/register/start')
        .send({ email })
        .expect(204);

      const res = await request(httpServer())
        .get('/api/v1/test/last-otp')
        .query({ email })
        .expect(200);

      expect(res.body).toMatchObject({ locale: 'az' }); // no User row yet -> default locale
      expect(res.body.code).toMatch(/^\d{6}$/);
      expect(typeof res.body.subject).toBe('string');

      // The recorded code is the real, usable code -- prove it verifies.
      await request(httpServer())
        .post('/api/v1/auth/register/verify')
        .send({ email, code: res.body.code })
        .expect(200);
    });
  });

  describe('POST /test/advance-invoicing', () => {
    it('rejects a missing simulatedDateIso', async () => {
      await request(httpServer())
        .post('/api/v1/test/advance-invoicing')
        .send({})
        .expect(400);
    });

    it('rejects an invalid simulatedDateIso', async () => {
      await request(httpServer())
        .post('/api/v1/test/advance-invoicing')
        .send({ simulatedDateIso: 'not-a-date' })
        .expect(400);
    });

    it('runs InvoicingService + DunningService and reports the created count', async () => {
      const { subscription } = await createBillingFixture();

      // Baku noon on the subscription's billingAnchorDay (15th) -- a real
      // billing day for this fixture, well within its trial window.
      const res = await request(httpServer())
        .post('/api/v1/test/advance-invoicing')
        .send({ simulatedDateIso: '2026-09-15T08:00:00.000Z' })
        .expect(201);

      expect(res.body).toEqual({ invoicesCreated: expect.any(Number) });
      expect(res.body.invoicesCreated).toBeGreaterThanOrEqual(1);

      const invoices = await prisma.invoice.findMany({
        where: { subscriptionId: subscription.id },
      });
      expect(invoices.length).toBeGreaterThanOrEqual(1);
      expect(Number(invoices[0].amountAzn)).toBe(0); // trial invoice
    });

    it('is idempotent for the same subscription/period', async () => {
      await createBillingFixture();

      const first = await request(httpServer())
        .post('/api/v1/test/advance-invoicing')
        .send({ simulatedDateIso: '2026-10-15T08:00:00.000Z' })
        .expect(201);
      expect(first.body.invoicesCreated).toBeGreaterThanOrEqual(1);

      const second = await request(httpServer())
        .post('/api/v1/test/advance-invoicing')
        .send({ simulatedDateIso: '2026-10-15T08:00:00.000Z' })
        .expect(201);
      expect(second.body.invoicesCreated).toBe(0);
    });
  });
});
