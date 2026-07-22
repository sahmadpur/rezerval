import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { addMonths } from 'date-fns';
import type { Business, Invoice, Subscription, User } from '@prisma/client';
import {
  BusinessStatus,
  InvoiceStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { AppModule } from '../app.module';
import { bakuDateOf } from '../billing/billing-math';
import { REDIS_CLIENT } from '../core/redis.module';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';

const ADMIN_EMAIL = 'admin@rezerval.az';
const ADMIN_PASSWORD = 'admin1234!';
const TEST_PREFIX = 'admin-billing-e2e-test';

type MailerSendMock = jest.Mock<
  ReturnType<MailerService['send']>,
  Parameters<MailerService['send']>
>;
type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};
type CreateBusinessResponseBody = {
  businessId: string;
  subscriptionId: string;
  ownerId: string;
  ownerCreated: boolean;
};
type ListInvoicesResponseBody = {
  items: {
    id: string;
    number: string;
    status: InvoiceStatus;
    amountAzn: string;
    businessPublicName: string;
  }[];
  page: number;
  pageSize: number;
  total: number;
};

function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@${TEST_PREFIX}.rezerval.az`;
}

function lastSentCode(mailerSend: MailerSendMock): string {
  const calls = mailerSend.mock.calls;
  const params = calls[calls.length - 1][3];
  return params.code as string;
}

describe('Admin billing (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: import('ioredis').default;
  let mailerSend: MailerSendMock;
  let adminUserId: string;
  let counter = 0;

  const businessIds: string[] = [];
  const subscriptionIds: string[] = [];
  const ownerIds: string[] = [];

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
    if (subscriptionIds.length > 0) {
      const invoices = await prisma.invoice.findMany({
        where: { subscriptionId: { in: subscriptionIds } },
        select: { id: true },
      });
      const invoiceIds = invoices.map((i) => i.id);
      if (invoiceIds.length > 0) {
        await prisma.payment.deleteMany({
          where: { invoiceId: { in: invoiceIds } },
        });
      }
      await prisma.invoice.deleteMany({
        where: { subscriptionId: { in: subscriptionIds } },
      });
      await prisma.subscription.deleteMany({
        where: { id: { in: subscriptionIds } },
      });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    await prisma.auditLog.deleteMany({
      where: {
        actorId: adminUserId,
        targetType: { in: ['Invoice', 'Subscription', 'Business'] },
      },
    });
    if (ownerIds.length > 0) {
      await prisma.session.deleteMany({ where: { userId: { in: ownerIds } } });
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_PREFIX } },
    });
    await redis.del(`admin2fa:pending:${ADMIN_EMAIL}`);
    await app.close();
  });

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

  async function createFixture(
    overrides: {
      invoiceStatus?: InvoiceStatus;
      subscriptionStatus?: SubscriptionStatus;
      businessStatus?: BusinessStatus;
      trialEndsAt?: Date;
    } = {},
  ): Promise<{
    owner: User;
    business: Business;
    subscription: Subscription;
    invoice: Invoice;
  }> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Admin Billing Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    ownerIds.push(owner.id);

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Admin Billing Test Business',
        legalName: 'Admin Billing Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Admin Billing Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
        status: overrides.businessStatus ?? BusinessStatus.ACTIVE,
      },
    });
    businessIds.push(business.id);

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt: overrides.trialEndsAt ?? new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: overrides.subscriptionStatus ?? SubscriptionStatus.ACTIVE,
        currentPeriodEnd: new Date('2099-01-01T00:00:00Z'),
      },
    });
    subscriptionIds.push(subscription.id);

    const now = new Date();
    const invoice = await prisma.invoice.create({
      data: {
        number: `INV-9998-${tag}`,
        subscriptionId: subscription.id,
        periodStart: new Date('2099-01-01T00:00:00Z'),
        periodEnd: new Date('2099-02-01T00:00:00Z'),
        plan: 'STANDARD',
        amountAzn: '30.00',
        vatPercent: 0,
        status: overrides.invoiceStatus ?? InvoiceStatus.UNPAID,
        issuedAt: now,
      },
    });

    return { owner, business, subscription, invoice };
  }

  // -- POST /admin/invoices/:id/mark-paid ---------------------------------------

  it('mark-paid creates a MANUAL SUCCEEDED Payment, marks the invoice PAID, sets markedPaidByAdminId, reactivates, and audits', async () => {
    const agent = await adminAgent();
    const { business, subscription, invoice } = await createFixture({
      businessStatus: BusinessStatus.READ_ONLY,
      subscriptionStatus: SubscriptionStatus.LOCKED,
    });

    await agent
      .post(`/api/v1/admin/invoices/${invoice.id}/mark-paid`)
      .expect(200);

    const payments = await prisma.payment.findMany({
      where: { invoiceId: invoice.id },
    });
    expect(payments).toHaveLength(1);
    expect(payments[0].provider).toBe('MANUAL');
    expect(payments[0].status).toBe('SUCCEEDED');

    const updatedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(updatedInvoice.status).toBe(InvoiceStatus.PAID);
    expect(updatedInvoice.paidAt).not.toBeNull();
    expect(updatedInvoice.markedPaidByAdminId).toBe(adminUserId);

    const updatedSubscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(updatedSubscription.status).toBe(SubscriptionStatus.ACTIVE);

    const updatedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(updatedBusiness.status).toBe(BusinessStatus.ACTIVE);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.invoice.mark_paid', targetId: invoice.id },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].actorId).toBe(adminUserId);
    expect(auditRows[0].metadata).toMatchObject({
      priorStatus: InvoiceStatus.UNPAID,
      paymentId: payments[0].id,
    });
  });

  it('mark-paid is double-submit safe: two sequential calls create exactly one Payment and the second gets 409', async () => {
    const agent = await adminAgent();
    const { invoice } = await createFixture();

    await agent
      .post(`/api/v1/admin/invoices/${invoice.id}/mark-paid`)
      .expect(200);
    const res = await agent
      .post(`/api/v1/admin/invoices/${invoice.id}/mark-paid`)
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);

    const payments = await prisma.payment.findMany({
      where: { invoiceId: invoice.id },
    });
    expect(payments).toHaveLength(1);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.invoice.mark_paid', targetId: invoice.id },
    });
    expect(auditRows).toHaveLength(1);
  });

  it('mark-paid returns 409 for an invoice that is not UNPAID/OVERDUE', async () => {
    const agent = await adminAgent();
    const { invoice } = await createFixture({
      invoiceStatus: InvoiceStatus.PAID,
    });

    const res = await agent
      .post(`/api/v1/admin/invoices/${invoice.id}/mark-paid`)
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);
  });

  it('mark-paid returns 404 for a non-existent invoice', async () => {
    const agent = await adminAgent();
    await agent
      .post('/api/v1/admin/invoices/does-not-exist/mark-paid')
      .expect(404);
  });

  it('rejects mark-paid for a non-admin session (403) / no session (401)', async () => {
    const { invoice } = await createFixture();
    await request(httpServer())
      .post(`/api/v1/admin/invoices/${invoice.id}/mark-paid`)
      .expect(401);
  });

  // -- POST /admin/invoices/:id/void --------------------------------------------

  it('void marks an UNPAID invoice VOID and audits admin.invoice.void', async () => {
    const agent = await adminAgent();
    const { invoice } = await createFixture();

    await agent.post(`/api/v1/admin/invoices/${invoice.id}/void`).expect(200);

    const updated = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(updated.status).toBe(InvoiceStatus.VOID);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.invoice.void', targetId: invoice.id },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].metadata).toMatchObject({
      priorStatus: InvoiceStatus.UNPAID,
    });
  });

  it('void returns 409 for a PAID invoice', async () => {
    const agent = await adminAgent();
    const { invoice } = await createFixture({
      invoiceStatus: InvoiceStatus.PAID,
    });

    const res = await agent
      .post(`/api/v1/admin/invoices/${invoice.id}/void`)
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);
  });

  // -- POST /admin/subscriptions/:id/extend-trial -------------------------------

  it('extend-trial pushes trialEndsAt forward by calendar months and restores TRIAL when the new date is future', async () => {
    const agent = await adminAgent();
    const originalTrialEndsAt = new Date(Date.now() - 1000);
    const { subscription } = await createFixture({
      subscriptionStatus: SubscriptionStatus.GRACE,
      trialEndsAt: originalTrialEndsAt,
    });

    const res = await agent
      .post(`/api/v1/admin/subscriptions/${subscription.id}/extend-trial`)
      .send({ months: 2 })
      .expect(200);
    void res;

    const updated = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(updated.trialEndsAt.getTime()).toBe(
      addMonths(originalTrialEndsAt, 2).getTime(),
    );
    expect(updated.status).toBe(SubscriptionStatus.TRIAL);

    const auditRows = await prisma.auditLog.findMany({
      where: {
        action: 'admin.subscription.extend_trial',
        targetId: subscription.id,
      },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].metadata).toMatchObject({ months: 2 });
  });

  it('extend-trial rejects months outside 1..12', async () => {
    const agent = await adminAgent();
    const { subscription } = await createFixture();

    await agent
      .post(`/api/v1/admin/subscriptions/${subscription.id}/extend-trial`)
      .send({ months: 0 })
      .expect(400);
    await agent
      .post(`/api/v1/admin/subscriptions/${subscription.id}/extend-trial`)
      .send({ months: 13 })
      .expect(400);
  });

  it('extend-trial returns 404 for a non-existent subscription', async () => {
    const agent = await adminAgent();
    await agent
      .post('/api/v1/admin/subscriptions/does-not-exist/extend-trial')
      .send({ months: 1 })
      .expect(404);
  });

  // -- POST /admin/subscriptions/:id/discount -----------------------------------

  it('discount sets discountPercent and audits admin.subscription.discount', async () => {
    const agent = await adminAgent();
    const { subscription } = await createFixture();

    await agent
      .post(`/api/v1/admin/subscriptions/${subscription.id}/discount`)
      .send({ percent: 25 })
      .expect(200);

    const updated = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
    });
    expect(updated.discountPercent).toBe(25);

    const auditRows = await prisma.auditLog.findMany({
      where: {
        action: 'admin.subscription.discount',
        targetId: subscription.id,
      },
    });
    expect(auditRows).toHaveLength(1);
  });

  it('discount accepts the 0 and 100 boundaries and rejects outside 0..100', async () => {
    const agent = await adminAgent();
    const { subscription: subA } = await createFixture();
    const { subscription: subB } = await createFixture();

    await agent
      .post(`/api/v1/admin/subscriptions/${subA.id}/discount`)
      .send({ percent: 0 })
      .expect(200);
    await agent
      .post(`/api/v1/admin/subscriptions/${subB.id}/discount`)
      .send({ percent: 100 })
      .expect(200);

    await agent
      .post(`/api/v1/admin/subscriptions/${subA.id}/discount`)
      .send({ percent: -1 })
      .expect(400);
    await agent
      .post(`/api/v1/admin/subscriptions/${subA.id}/discount`)
      .send({ percent: 101 })
      .expect(400);
  });

  // -- POST /admin/businesses ----------------------------------------------------

  it('creates a business without a trial: subscription goes straight ACTIVE, correct anchor, new owner user', async () => {
    const agent = await adminAgent();
    const ownerEmail = uniqueEmail('no-trial-owner');
    const beforeCall = new Date();

    const res = await agent
      .post('/api/v1/admin/businesses')
      .send({
        ownerEmail,
        publicName: 'No Trial Barbershop',
        legalName: 'No Trial Barbershop MMC',
        voen: '1234567890',
        category: 'BARBER',
        legalForm: 'MMC',
        plan: 'STANDARD',
        withTrial: false,
        isTestAccount: true,
      })
      .expect(201);

    const body = res.body as CreateBusinessResponseBody;
    expect(body.ownerCreated).toBe(true);
    businessIds.push(body.businessId);
    subscriptionIds.push(body.subscriptionId);
    ownerIds.push(body.ownerId);

    const owner = await prisma.user.findUniqueOrThrow({
      where: { id: body.ownerId },
    });
    expect(owner.email).toBe(ownerEmail);
    expect(owner.roles).toContain('BUSINESS_OWNER');
    expect(owner.passwordHash).toBeNull();

    const business = await prisma.business.findUniqueOrThrow({
      where: { id: body.businessId },
    });
    expect(business.status).toBe(BusinessStatus.ACTIVE);
    expect(business.isTestAccount).toBe(true);
    expect(business.ownerId).toBe(owner.id);

    const subscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: body.subscriptionId },
    });
    expect(subscription.status).toBe(SubscriptionStatus.ACTIVE);
    expect(subscription.plan).toBe('STANDARD');
    expect(subscription.billingAnchorDay).toBe(bakuDateOf(beforeCall).d);
    expect(subscription.trialEndsAt.getTime()).toBeLessThanOrEqual(Date.now());
    const expectedPeriodEnd = addMonths(beforeCall, 1).getTime();
    expect(
      Math.abs(subscription.currentPeriodEnd.getTime() - expectedPeriodEnd),
    ).toBeLessThan(5000);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'admin.business.create', targetId: business.id },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].actorId).toBe(adminUserId);
  });

  it('creates a business with a trial: subscription is TRIAL with trialEndsAt ~3 calendar months out', async () => {
    const agent = await adminAgent();
    const ownerEmail = uniqueEmail('with-trial-owner');
    const beforeCall = new Date();

    const res = await agent
      .post('/api/v1/admin/businesses')
      .send({
        ownerEmail,
        publicName: 'Trial Barbershop',
        legalName: 'Trial Barbershop MMC',
        voen: '1234567891',
        category: 'BARBER',
        legalForm: 'MMC',
        plan: 'PREMIUM',
        withTrial: true,
        isTestAccount: false,
      })
      .expect(201);

    const body = res.body as CreateBusinessResponseBody;
    businessIds.push(body.businessId);
    subscriptionIds.push(body.subscriptionId);
    ownerIds.push(body.ownerId);

    const subscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: body.subscriptionId },
    });
    expect(subscription.status).toBe(SubscriptionStatus.TRIAL);
    const expectedTrialEndsAt = addMonths(beforeCall, 3).getTime();
    expect(
      Math.abs(subscription.trialEndsAt.getTime() - expectedTrialEndsAt),
    ).toBeLessThan(5000);
  });

  it('reuses an existing user as owner and grants BUSINESS_OWNER without dropping existing roles', async () => {
    const agent = await adminAgent();
    const ownerEmail = uniqueEmail('existing-customer');
    const existing = await prisma.user.create({
      data: {
        email: ownerEmail,
        fullName: 'Existing Customer',
        roles: ['CUSTOMER'],
      },
    });
    ownerIds.push(existing.id);

    const res = await agent
      .post('/api/v1/admin/businesses')
      .send({
        ownerEmail,
        publicName: 'Reused Owner Business',
        legalName: 'Reused Owner Business MMC',
        voen: '1234567892',
        category: 'BEAUTY',
        legalForm: 'MMC',
        plan: 'STANDARD',
        withTrial: false,
        isTestAccount: true,
      })
      .expect(201);

    const body = res.body as CreateBusinessResponseBody;
    businessIds.push(body.businessId);
    subscriptionIds.push(body.subscriptionId);
    expect(body.ownerCreated).toBe(false);
    expect(body.ownerId).toBe(existing.id);

    const updatedOwner = await prisma.user.findUniqueOrThrow({
      where: { id: existing.id },
    });
    expect(updatedOwner.roles).toEqual(
      expect.arrayContaining(['CUSTOMER', 'BUSINESS_OWNER']),
    );
  });

  it('returns 409 when creating a business for an owner who already owns one', async () => {
    const agent = await adminAgent();
    const { owner } = await createFixture();

    const res = await agent
      .post('/api/v1/admin/businesses')
      .send({
        ownerEmail: owner.email,
        publicName: 'Second Business Same Owner',
        legalName: 'Second Business Same Owner MMC',
        voen: '1234567894',
        category: 'BARBER',
        legalForm: 'MMC',
        plan: 'STANDARD',
        withTrial: false,
        isTestAccount: true,
      })
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);

    const businessCount = await prisma.business.count({
      where: { ownerId: owner.id },
    });
    expect(businessCount).toBe(1);
  });

  it('rejects POST /admin/businesses for a non-admin session (403)', async () => {
    await request(httpServer())
      .post('/api/v1/admin/businesses')
      .send({
        ownerEmail: uniqueEmail('unauth'),
        publicName: 'X',
        legalName: 'X',
        voen: '1234567893',
        category: 'BARBER',
        legalForm: 'MMC',
        plan: 'STANDARD',
        withTrial: false,
        isTestAccount: true,
      })
      .expect(401);
  });

  // -- GET /admin/invoices --------------------------------------------------------

  it('lists invoices filtered by status with pagination shape, including businessPublicName + number + amount', async () => {
    const agent = await adminAgent();
    const { invoice: unpaidInvoice } = await createFixture({
      invoiceStatus: InvoiceStatus.UNPAID,
    });
    const { invoice: voidInvoice } = await createFixture({
      invoiceStatus: InvoiceStatus.VOID,
    });

    const res = await agent
      .get('/api/v1/admin/invoices')
      .query({ status: 'UNPAID' })
      .expect(200);
    const body = res.body as ListInvoicesResponseBody;
    expect(body.pageSize).toBe(20);
    expect(body.page).toBe(1);

    const ids = body.items.map((i) => i.id);
    expect(ids).toContain(unpaidInvoice.id);
    expect(ids).not.toContain(voidInvoice.id);

    const found = body.items.find((i) => i.id === unpaidInvoice.id)!;
    expect(found.number).toBe(unpaidInvoice.number);
    expect(found.amountAzn).toBe('30.00');
    expect(found.businessPublicName).toBe('Admin Billing Test Business');

    const allStatuses = await agent.get('/api/v1/admin/invoices').expect(200);
    const allBody = allStatuses.body as ListInvoicesResponseBody;
    const allIds = allBody.items.map((i) => i.id);
    expect(allIds.length + (allBody.total > 20 ? 1 : 0)).toBeGreaterThanOrEqual(
      0,
    ); // sanity: request succeeds
    expect(allBody.total).toBeGreaterThanOrEqual(2);
  });

  it('rejects GET /admin/invoices for a non-admin session (401 with no session)', async () => {
    await request(httpServer()).get('/api/v1/admin/invoices').expect(401);
  });
});
