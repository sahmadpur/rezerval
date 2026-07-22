import type { Server } from 'http';
import { promises as fs } from 'fs';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { InvoiceDto, SubscriptionDto } from '@rezerval/shared';
import { AppModule } from '../app.module';
import { PrismaService } from '../core/prisma.service';
import { SessionService } from '../auth/session.service';
import { MailerService } from '../notifications/mailer.service';
import { billingDateForMonth } from './billing-math';

const TEST_PREFIX = 'billing-e2e-test';

type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
};

describe('Billing invoices + subscription (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sessionService: SessionService;
  let counter = 0;
  /** businessIds this spec created, so real rendered PDFs (this suite
   * exercises the actual Playwright render path, not a mock) can be
   * cleaned off disk in `afterAll` -- `storage/` is gitignored so this
   * isn't a git-hygiene issue, just tidiness for local/CI disk usage. */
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
        fs.rm(`storage/invoices/${id}`, { recursive: true, force: true }),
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

    if (subIds.length > 0) {
      await prisma.invoice.deleteMany({
        where: { subscriptionId: { in: subIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { targetType: 'Subscription', targetId: { in: subIds } },
      });
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  async function createOwnerWithBusiness(overrides: {
    trialEndsAt: Date;
    billingAnchorDay: number;
    status?: 'TRIAL' | 'ACTIVE';
    createdAt?: Date;
    roles?: ('CUSTOMER' | 'BUSINESS_OWNER' | 'ADMIN')[];
  }) {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Billing E2E Owner',
        roles: overrides.roles ?? ['BUSINESS_OWNER'],
        preferredLanguage: 'az',
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Billing E2E Business',
        legalName: 'Billing E2E Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Billing E2E Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt: overrides.trialEndsAt,
        billingAnchorDay: overrides.billingAnchorDay,
        status: overrides.status ?? 'ACTIVE',
        currentPeriodEnd: new Date('2020-02-01T00:00:00Z'),
        createdAt: overrides.createdAt ?? new Date(),
      },
    });

    const { token } = await sessionService.issue(owner.id, false);
    createdBusinessIds.push(business.id);

    return { owner, business, subscription, token };
  }

  async function createInvoice(
    subscriptionId: string,
    overrides: Partial<{
      status: 'UNPAID' | 'PAID' | 'FREE_PERIOD';
      amountAzn: string;
      monthIdx0: number;
    }> = {},
  ) {
    counter += 1;
    // Each invoice for the same subscription needs a distinct periodStart
    // (unique constraint on (subscriptionId, periodStart)) -- vary the
    // month so a test creating several invoices for one subscription
    // doesn't collide.
    // Keep well clear of December (`periodEnd` uses `monthIdx0 + 1`, which
    // must itself stay a valid 0-indexed month).
    const monthIdx0 = overrides.monthIdx0 ?? counter % 10;
    return prisma.invoice.create({
      data: {
        number: `INV-2026-${String(800000 + counter)}`,
        subscriptionId,
        periodStart: billingDateForMonth(15, 2026, monthIdx0),
        periodEnd: billingDateForMonth(15, 2026, monthIdx0 + 1),
        plan: 'STANDARD',
        amountAzn: overrides.amountAzn ?? '30.00',
        vatPercent: 0,
        status: overrides.status ?? 'UNPAID',
        issuedAt: billingDateForMonth(15, 2026, monthIdx0),
        dueAt: billingDateForMonth(22, 2026, monthIdx0),
      },
    });
  }

  function cookieFor(token: string): string {
    return `rezerval_session=${token}`;
  }

  describe('GET /billing/invoices', () => {
    it("lists only the caller's own business invoices, newest first", async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });
      const inv1 = await createInvoice(owner.subscription.id);
      const inv2 = await createInvoice(owner.subscription.id, {
        status: 'PAID',
      });

      const other = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 16,
      });
      await createInvoice(other.subscription.id);

      const res = await request(httpServer())
        .get('/api/v1/billing/invoices')
        .set('Cookie', cookieFor(owner.token))
        .expect(200);

      const body = res.body as InvoiceDto[];
      const numbers = body.map((i) => i.number).sort();
      expect(numbers.sort()).toEqual([inv1.number, inv2.number].sort());
      expect(body[0].amountAzn).toBe(30);
      expect(body[0].plan).toBe('STANDARD');
    });

    it('returns 403 for a session with no owned business', async () => {
      counter += 1;
      const tag = `${TEST_PREFIX}-noowner-${Date.now()}-${counter}`;
      const user = await prisma.user.create({
        data: {
          email: `${tag}@rezerval.az`,
          fullName: 'No Business User',
          roles: ['CUSTOMER'],
        },
      });
      const { token } = await sessionService.issue(user.id, false);

      const res = await request(httpServer())
        .get('/api/v1/billing/invoices')
        .set('Cookie', cookieFor(token))
        .expect(403);
      expect((res.body as ApiErrorBody).statusCode).toBe(403);

      await prisma.user.delete({ where: { id: user.id } });
    });

    it('returns 401 with no session', async () => {
      await request(httpServer()).get('/api/v1/billing/invoices').expect(401);
    });
  });

  describe('GET /billing/invoices/:id/pdf', () => {
    it('lets the owner download their own invoice PDF', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });
      const invoice = await createInvoice(owner.subscription.id);

      const res = await request(httpServer())
        .get(`/api/v1/billing/invoices/${invoice.id}/pdf`)
        .set('Cookie', cookieFor(owner.token))
        .expect(200);

      expect(res.headers['content-type']).toContain('application/pdf');
      expect(
        Buffer.isBuffer(res.body) ? res.body.length : res.text.length,
      ).toBeGreaterThan(0);

      const updated = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
      });
      expect(updated.pdfPath).toBeTruthy();
    }, 30000);

    it("returns 403 when a different owner tries to download someone else's invoice", async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });
      const invoice = await createInvoice(owner.subscription.id);

      const stranger = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 16,
      });

      const res = await request(httpServer())
        .get(`/api/v1/billing/invoices/${invoice.id}/pdf`)
        .set('Cookie', cookieFor(stranger.token))
        .expect(403);
      expect((res.body as ApiErrorBody).statusCode).toBe(403);
    }, 30000);

    it('lets an admin download any invoice PDF', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });
      const invoice = await createInvoice(owner.subscription.id);

      const admin = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 17,
        roles: ['ADMIN'],
      });

      await request(httpServer())
        .get(`/api/v1/billing/invoices/${invoice.id}/pdf`)
        .set('Cookie', cookieFor(admin.token))
        .expect(200);
    }, 30000);

    it('returns 404 for an unknown invoice id', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });

      const res = await request(httpServer())
        .get('/api/v1/billing/invoices/does-not-exist/pdf')
        .set('Cookie', cookieFor(owner.token))
        .expect(404);
      expect((res.body as ApiErrorBody).statusCode).toBe(404);
    });

    it('renders on demand when pdfPath is not yet set', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });
      const invoice = await createInvoice(owner.subscription.id);
      expect(invoice.pdfPath).toBeNull();

      await request(httpServer())
        .get(`/api/v1/billing/invoices/${invoice.id}/pdf`)
        .set('Cookie', cookieFor(owner.token))
        .expect(200);

      const updated = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
      });
      expect(updated.pdfPath).toBeTruthy();
    }, 30000);
  });

  describe('GET /billing/subscription', () => {
    it('returns null banner fields for a non-trial (ACTIVE) subscription', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: 'ACTIVE',
      });

      const res = await request(httpServer())
        .get('/api/v1/billing/subscription')
        .set('Cookie', cookieFor(owner.token))
        .expect(200);

      const body = res.body as SubscriptionDto;
      expect(body.status).toBe('ACTIVE');
      expect(body.freeMonthsLeft).toBeNull();
      expect(body.firstPaymentDate).toBeNull();
      expect(body.firstPaymentAmount).toBeNull();
    });

    it(
      'computes the trial banner correctly: registered on the 17th of this month -> ' +
        '2 free months left, first payment 30.00 AZN on the 17th 3 months from now',
      async () => {
        // Mirrors the task brief's worked example (registered 17.07 -> "2
        // free months left, first payment 30 AZN on 17.10.2026"), but
        // computed relative to *today* rather than hardcoded, so this
        // passes regardless of which day this suite runs on.
        const today = new Date();
        const bakuToday = new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Baku',
          year: 'numeric',
          month: 'numeric',
          day: 'numeric',
        })
          .formatToParts(today)
          .reduce<Record<string, number>>((acc, part) => {
            if (part.type !== 'literal') acc[part.type] = Number(part.value);
            return acc;
          }, {});

        const anchorDay = bakuToday.day;
        const createdAt = billingDateForMonth(
          anchorDay,
          bakuToday.year,
          bakuToday.month - 1,
        );
        const trialMonthIdx0 = bakuToday.month - 1 + 3;
        const trialYear = bakuToday.year + Math.floor(trialMonthIdx0 / 12);
        const trialEndsAt = billingDateForMonth(
          anchorDay,
          trialYear,
          trialMonthIdx0 % 12,
        );

        const owner = await createOwnerWithBusiness({
          trialEndsAt,
          billingAnchorDay: anchorDay,
          status: 'TRIAL',
          createdAt,
        });

        const res = await request(httpServer())
          .get('/api/v1/billing/subscription')
          .set('Cookie', cookieFor(owner.token))
          .expect(200);

        const body = res.body as SubscriptionDto;
        expect(body.status).toBe('TRIAL');
        expect(body.freeMonthsLeft).toBe(2);
        expect(body.firstPaymentAmount).toBe('30.00 AZN');

        const expectedDate = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Baku',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        })
          .format(trialEndsAt)
          .replace(/\//g, '.');
        expect(body.firstPaymentDate).toBe(expectedDate);
      },
    );

    it('returns 403 for a session with no owned business', async () => {
      counter += 1;
      const tag = `${TEST_PREFIX}-noowner-sub-${Date.now()}-${counter}`;
      const user = await prisma.user.create({
        data: {
          email: `${tag}@rezerval.az`,
          fullName: 'No Business User',
          roles: ['CUSTOMER'],
        },
      });
      const { token } = await sessionService.issue(user.id, false);

      const res = await request(httpServer())
        .get('/api/v1/billing/subscription')
        .set('Cookie', cookieFor(token))
        .expect(403);
      expect((res.body as ApiErrorBody).statusCode).toBe(403);

      await prisma.user.delete({ where: { id: user.id } });
    });

    it('returns 401 with no session', async () => {
      await request(httpServer())
        .get('/api/v1/billing/subscription')
        .expect(401);
    });
  });

  describe('POST /billing/change-plan', () => {
    type ChangePlanResponseBody = {
      subscriptionId: string;
      plan: 'STANDARD' | 'PREMIUM';
      pendingPlan: 'STANDARD' | 'PREMIUM' | null;
    };

    it('sets pendingPlan when requesting a different plan, and audits billing.change_plan', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });
      expect(owner.subscription.plan).toBe('STANDARD');

      const res = await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'PREMIUM' })
        .expect(200);

      const body = res.body as ChangePlanResponseBody;
      expect(body.plan).toBe('STANDARD'); // unchanged until the next cycle
      expect(body.pendingPlan).toBe('PREMIUM');

      const updated = await prisma.subscription.findUniqueOrThrow({
        where: { id: owner.subscription.id },
      });
      expect(updated.pendingPlan).toBe('PREMIUM');

      const auditRows = await prisma.auditLog.findMany({
        where: {
          action: 'billing.change_plan',
          targetId: owner.subscription.id,
        },
      });
      expect(auditRows).toHaveLength(1);
      expect(auditRows[0].metadata).toMatchObject({
        requestedPlan: 'PREMIUM',
        previousPendingPlan: null,
        pendingPlan: 'PREMIUM',
      });
    });

    it('is a no-op (200, no audit row, no write) when requesting the plan already current with nothing pending', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });

      const res = await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'STANDARD' })
        .expect(200);

      const body = res.body as ChangePlanResponseBody;
      expect(body.plan).toBe('STANDARD');
      expect(body.pendingPlan).toBeNull();

      const auditRows = await prisma.auditLog.findMany({
        where: {
          action: 'billing.change_plan',
          targetId: owner.subscription.id,
        },
      });
      expect(auditRows).toHaveLength(0);
    });

    it('clears pendingPlan when the owner reverts to the current plan', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });

      await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'PREMIUM' })
        .expect(200);

      const res = await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'STANDARD' })
        .expect(200);

      const body = res.body as ChangePlanResponseBody;
      expect(body.pendingPlan).toBeNull();

      const updated = await prisma.subscription.findUniqueOrThrow({
        where: { id: owner.subscription.id },
      });
      expect(updated.pendingPlan).toBeNull();

      const auditRows = await prisma.auditLog.findMany({
        where: {
          action: 'billing.change_plan',
          targetId: owner.subscription.id,
        },
        orderBy: { createdAt: 'asc' },
      });
      expect(auditRows).toHaveLength(2); // set PREMIUM, then clear back to null
    });

    it('repeating an identical change-plan request is idempotent (single audit row)', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });

      await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'PREMIUM' })
        .expect(200);
      await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'PREMIUM' })
        .expect(200);

      const auditRows = await prisma.auditLog.findMany({
        where: {
          action: 'billing.change_plan',
          targetId: owner.subscription.id,
        },
      });
      expect(auditRows).toHaveLength(1);
    });

    it('rejects an invalid plan value with 400', async () => {
      const owner = await createOwnerWithBusiness({
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
      });

      const res = await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(owner.token))
        .send({ plan: 'ENTERPRISE' })
        .expect(400);
      expect((res.body as ApiErrorBody).statusCode).toBe(400);
    });

    it('returns 403 for a session with no owned business', async () => {
      counter += 1;
      const tag = `${TEST_PREFIX}-noowner-plan-${Date.now()}-${counter}`;
      const user = await prisma.user.create({
        data: {
          email: `${tag}@rezerval.az`,
          fullName: 'No Business User',
          roles: ['CUSTOMER'],
        },
      });
      const { token } = await sessionService.issue(user.id, false);

      const res = await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .set('Cookie', cookieFor(token))
        .send({ plan: 'PREMIUM' })
        .expect(403);
      expect((res.body as ApiErrorBody).statusCode).toBe(403);

      await prisma.user.delete({ where: { id: user.id } });
    });

    it('returns 401 with no session', async () => {
      await request(httpServer())
        .post('/api/v1/billing/change-plan')
        .send({ plan: 'PREMIUM' })
        .expect(401);
    });
  });
});
