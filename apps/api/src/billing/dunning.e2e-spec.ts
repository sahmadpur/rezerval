import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { addDays } from 'date-fns';
import type { Business, Subscription, User } from '@prisma/client';
import {
  BusinessStatus,
  InvoiceStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { AppModule } from '../app.module';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { DunningService } from './dunning.service';

const TEST_PREFIX = 'dunning-e2e-test';

type PublicProfileResponseBody = {
  slug: string;
  acceptingBookings: boolean;
};

/**
 * Proves the full Task 4.4 -> Task 2.1/3.2 chain end to end: an UNPAID
 * invoice aging past day 7 drives `DunningService` to LOCK the subscription
 * and put the business READ_ONLY, and that READ_ONLY status is what the
 * *public* booking surface (`GET /public/businesses/:slug`, owned by Task
 * 2.1) actually reads to decide `acceptingBookings`. Does NOT exercise
 * booking creation itself (Task 3.2's booking-create 409 enforcement) --
 * that module isn't in this worktree; see the task brief.
 */
describe('Dunning -> READ_ONLY enforcement chain (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let dunning: DunningService;
  let counter = 0;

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
    dunning = moduleRef.get(DunningService);

    await purgeTestData();
  });

  afterAll(async () => {
    await purgeTestData();
    await app.close();
  });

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
      await prisma.invoice.deleteMany({
        where: { subscriptionId: { in: subIds } },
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

  async function createFixture(issuedAt: Date): Promise<{
    owner: User;
    business: Business;
    subscription: Subscription;
    invoiceId: string;
  }> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Dunning E2E Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Dunning E2E Business',
        legalName: 'Dunning E2E Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Dunning E2E Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
        status: BusinessStatus.ACTIVE,
      },
    });

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodEnd: new Date('2099-01-01T00:00:00Z'),
      },
    });

    const invoice = await prisma.invoice.create({
      data: {
        number: `INV-9999-${tag}`,
        subscriptionId: subscription.id,
        periodStart: new Date('2099-01-01T00:00:00Z'),
        periodEnd: new Date('2099-02-01T00:00:00Z'),
        plan: 'STANDARD',
        amountAzn: '30.00',
        vatPercent: 0,
        status: InvoiceStatus.UNPAID,
        issuedAt,
        dueAt: addDays(issuedAt, 7),
      },
    });

    return { owner, business, subscription, invoiceId: invoice.id };
  }

  it('LOCKED subscription -> business READ_ONLY -> GET /public/businesses/:slug shows acceptingBookings:false', async () => {
    const issuedAt = new Date('2026-01-01T05:00:00.000Z');
    const { business, subscription, invoiceId } = await createFixture(issuedAt);

    // Before dunning runs: still ACTIVE, still accepting bookings.
    const before = await request(httpServer())
      .get(`/api/v1/public/businesses/${business.slug}`)
      .expect(200);
    expect((before.body as PublicProfileResponseBody).acceptingBookings).toBe(
      true,
    );

    // Age the invoice past day 7 and run the real DunningService (as the
    // daily processor would).
    await dunning.runDaily(addDays(issuedAt, 7));

    const lockedSubscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(lockedSubscription.status).toBe(SubscriptionStatus.LOCKED);

    const readOnlyBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(readOnlyBusiness.status).toBe(BusinessStatus.READ_ONLY);

    const lockedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(lockedInvoice.status).toBe(InvoiceStatus.OVERDUE);

    // The chain this test exists to prove: the public booking surface
    // (Task 2.1) reads `business.status` directly, so the READ_ONLY flip
    // above is immediately visible there.
    const after = await request(httpServer())
      .get(`/api/v1/public/businesses/${business.slug}`)
      .expect(200);
    const afterBody = after.body as PublicProfileResponseBody;
    expect(afterBody.slug).toBe(business.slug);
    expect(afterBody.acceptingBookings).toBe(false);
  });
});
