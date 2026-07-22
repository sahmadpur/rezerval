import type { Server } from 'http';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { addDays } from 'date-fns';
import type { Business, Invoice, Subscription, User } from '@prisma/client';
import {
  BusinessStatus,
  InvoiceStatus,
  PaymentProviderKind,
  PaymentStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { AppModule } from '../app.module';
import { APP_CONFIG, loadConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { SessionService } from '../auth/session.service';

const TEST_PREFIX = 'payments-e2e-test';

type ApiErrorBody = {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
};

type PayResponseBody = { redirectUrl: string };

async function buildApp(configOverrides?: {
  AZBANK_API_KEY?: string;
}): Promise<INestApplication> {
  const moduleBuilder = Test.createTestingModule({ imports: [AppModule] });
  if (configOverrides) {
    moduleBuilder.overrideProvider(APP_CONFIG).useValue({
      ...loadConfig(),
      ...configOverrides,
    });
  }
  const moduleRef: TestingModule = await moduleBuilder.compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  return app;
}

describe('Payments (e2e)', () => {
  let unconfiguredApp: INestApplication;
  let configuredApp: INestApplication;
  let prisma: PrismaService;
  let sessions: SessionService;
  let counter = 0;

  beforeAll(async () => {
    unconfiguredApp = await buildApp();
    configuredApp = await buildApp({ AZBANK_API_KEY: 'e2e-test-key' });

    prisma = unconfiguredApp.get(PrismaService);
    sessions = unconfiguredApp.get(SessionService);
  });

  afterAll(async () => {
    await purgeTestData();
    await unconfiguredApp.close();
    await configuredApp.close();
  });

  function unconfiguredServer(): Server {
    return unconfiguredApp.getHttpServer() as Server;
  }
  function configuredServer(): Server {
    return configuredApp.getHttpServer() as Server;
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
        const payments = await prisma.payment.findMany({
          where: { invoiceId: { in: invoiceIds } },
          select: { id: true },
        });
        const paymentIds = payments.map((p) => p.id);
        if (paymentIds.length > 0) {
          await prisma.auditLog.deleteMany({
            where: { targetType: 'Payment', targetId: { in: paymentIds } },
          });
        }
        await prisma.payment.deleteMany({
          where: { invoiceId: { in: invoiceIds } },
        });
      }
      await prisma.invoice.deleteMany({
        where: { subscriptionId: { in: subIds } },
      });
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: businessIds } },
      });
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.session.deleteMany({ where: { userId: { in: ownerIds } } });
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  async function createFixture(
    overrides: {
      invoiceStatus?: InvoiceStatus;
      subscriptionStatus?: SubscriptionStatus;
      businessStatus?: BusinessStatus;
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
        fullName: 'Payments Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Payments Test Business',
        legalName: 'Payments Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Payments Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
        status: overrides.businessStatus ?? BusinessStatus.ACTIVE,
      },
    });

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt: new Date('2020-01-01T00:00:00Z'),
        billingAnchorDay: 15,
        status: overrides.subscriptionStatus ?? SubscriptionStatus.ACTIVE,
        currentPeriodEnd: new Date('2099-01-01T00:00:00Z'),
      },
    });

    const now = new Date();
    const invoice = await prisma.invoice.create({
      data: {
        number: `INV-9999-${tag}`,
        subscriptionId: subscription.id,
        periodStart: new Date('2099-01-01T00:00:00Z'),
        periodEnd: new Date('2099-02-01T00:00:00Z'),
        plan: 'STANDARD',
        amountAzn: '30.00',
        vatPercent: 0,
        status: overrides.invoiceStatus ?? InvoiceStatus.UNPAID,
        issuedAt: now,
        dueAt: addDays(now, 7),
      },
    });

    return { owner, business, subscription, invoice };
  }

  async function ownerCookie(ownerId: string): Promise<string> {
    const { token } = await sessions.issue(ownerId, false);
    return `rezerval_session=${token}`;
  }

  // -- POST /billing/invoices/:id/pay -----------------------------------------

  it('returns 503 PAYMENT_NOT_AVAILABLE when the provider is unconfigured', async () => {
    const { owner, invoice } = await createFixture();
    const cookie = await ownerCookie(owner.id);

    const res = await request(unconfiguredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(503);

    expect(res.body).toEqual({
      statusCode: 503,
      error: 'ServiceUnavailable',
      message: 'PAYMENT_NOT_AVAILABLE',
    });

    const payments = await prisma.payment.findMany({
      where: { invoiceId: invoice.id },
    });
    expect(payments).toHaveLength(0);
  });

  it('returns 403 when the caller does not own the invoice business', async () => {
    const { invoice } = await createFixture();
    const other = await prisma.user.create({
      data: {
        email: `${TEST_PREFIX}-other-${Date.now()}@rezerval.az`,
        fullName: 'Not The Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    const cookie = await ownerCookie(other.id);

    const res = await request(unconfiguredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(403);
    expect((res.body as ApiErrorBody).statusCode).toBe(403);

    await prisma.session.deleteMany({ where: { userId: other.id } });
    await prisma.user.delete({ where: { id: other.id } });
  });

  it('returns 401 with no session', async () => {
    const { invoice } = await createFixture();
    await request(unconfiguredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .expect(401);
  });

  it('returns 409 when the invoice is not UNPAID/OVERDUE', async () => {
    const { owner, invoice } = await createFixture({
      invoiceStatus: InvoiceStatus.PAID,
    });
    const cookie = await ownerCookie(owner.id);

    const res = await request(unconfiguredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(409);
    expect((res.body as ApiErrorBody).statusCode).toBe(409);
  });

  it('creates an INITIATED Payment and returns a redirectUrl when the provider is configured', async () => {
    const { owner, invoice } = await createFixture();
    const cookie = await ownerCookie(owner.id);

    const res = await request(configuredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(200);

    const body = res.body as PayResponseBody;
    expect(typeof body.redirectUrl).toBe('string');
    expect(body.redirectUrl.length).toBeGreaterThan(0);

    const payments = await prisma.payment.findMany({
      where: { invoiceId: invoice.id },
    });
    expect(payments).toHaveLength(1);
    expect(payments[0].status).toBe(PaymentStatus.INITIATED);
    expect(payments[0].provider).toBe(PaymentProviderKind.PLACEHOLDER_AZBANK);
    expect(payments[0].externalRef).not.toBeNull();

    const unchangedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(unchangedInvoice.status).toBe(InvoiceStatus.UNPAID);
  });

  it('returns 404 for a non-existent invoice', async () => {
    const { owner } = await createFixture();
    const cookie = await ownerCookie(owner.id);

    await request(unconfiguredServer())
      .post('/api/v1/billing/invoices/does-not-exist/pay')
      .set('Cookie', cookie)
      .expect(404);
  });

  // -- POST /payments/callback/azbank -----------------------------------------

  it('SUCCEEDED callback marks payment + invoice PAID, reactivates a READ_ONLY/GRACE business, and audits payment.callback', async () => {
    const { owner, business, invoice } = await createFixture({
      businessStatus: BusinessStatus.READ_ONLY,
      subscriptionStatus: SubscriptionStatus.GRACE,
    });
    const cookie = await ownerCookie(owner.id);

    const payRes = await request(configuredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(200);
    void payRes;

    const payment = await prisma.payment.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });

    await request(configuredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: payment.externalRef, status: 'SUCCEEDED' })
      .expect(200);

    const updatedPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(updatedPayment.status).toBe(PaymentStatus.SUCCEEDED);
    expect(updatedPayment.rawPayload).toMatchObject({ status: 'SUCCEEDED' });

    const updatedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(updatedInvoice.status).toBe(InvoiceStatus.PAID);
    expect(updatedInvoice.paidAt).not.toBeNull();

    const updatedSubscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: updatedInvoice.subscriptionId },
    });
    expect(updatedSubscription.status).toBe(SubscriptionStatus.ACTIVE);

    const updatedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(updatedBusiness.status).toBe(BusinessStatus.ACTIVE);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'payment.callback', targetId: payment.id },
    });
    expect(auditRows).toHaveLength(1);
    expect((auditRows[0].metadata as { status: string }).status).toBe(
      'SUCCEEDED',
    );
  });

  it('a SUCCEEDED callback for an invoice voided after payInvoice does not resurrect it to PAID (no reactivation)', async () => {
    const { owner, business, invoice } = await createFixture({
      businessStatus: BusinessStatus.READ_ONLY,
      subscriptionStatus: SubscriptionStatus.GRACE,
    });
    const cookie = await ownerCookie(owner.id);

    await request(configuredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(200);

    const payment = await prisma.payment.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });

    // Simulate an admin voiding the invoice while the payment is in flight
    // (e.g. via AdminBillingService.voidInvoice, exercised directly here).
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { status: InvoiceStatus.VOID },
    });

    await request(configuredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: payment.externalRef, status: 'SUCCEEDED' })
      .expect(200);

    const updatedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(updatedInvoice.status).toBe(InvoiceStatus.VOID);
    expect(updatedInvoice.paidAt).toBeNull();

    const updatedPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(updatedPayment.status).toBe(PaymentStatus.FAILED);

    // No resurrection: reactivation must not have run.
    const updatedSubscription = await prisma.subscription.findUniqueOrThrow({
      where: { id: updatedInvoice.subscriptionId },
    });
    expect(updatedSubscription.status).toBe(SubscriptionStatus.GRACE);

    const updatedBusiness = await prisma.business.findUniqueOrThrow({
      where: { id: business.id },
    });
    expect(updatedBusiness.status).toBe(BusinessStatus.READ_ONLY);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'payment.callback', targetId: payment.id },
    });
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].metadata).toMatchObject({
      status: 'FAILED',
      reason: 'invoice_not_payable',
    });
  });

  it('FAILED callback marks payment FAILED and leaves the invoice untouched', async () => {
    const { owner, invoice } = await createFixture();
    const cookie = await ownerCookie(owner.id);

    await request(configuredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(200);

    const payment = await prisma.payment.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });

    await request(configuredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: payment.externalRef, status: 'FAILED' })
      .expect(200);

    const updatedPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(updatedPayment.status).toBe(PaymentStatus.FAILED);

    const unchangedInvoice = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(unchangedInvoice.status).toBe(InvoiceStatus.UNPAID);
    expect(unchangedInvoice.paidAt).toBeNull();
  });

  it('is idempotent: a second SUCCEEDED callback for an already-resolved payment is a no-op', async () => {
    const { owner, invoice } = await createFixture();
    const cookie = await ownerCookie(owner.id);

    await request(configuredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(200);

    const payment = await prisma.payment.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });

    await request(configuredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: payment.externalRef, status: 'SUCCEEDED' })
      .expect(200);
    await request(configuredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: payment.externalRef, status: 'FAILED' })
      .expect(200);

    const finalPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    // The first (SUCCEEDED) callback wins; the second is a no-op, not a downgrade.
    expect(finalPayment.status).toBe(PaymentStatus.SUCCEEDED);

    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'payment.callback', targetId: payment.id },
    });
    expect(auditRows).toHaveLength(1);
  });

  it('is safe under two truly concurrent SUCCEEDED callback deliveries for the same payment', async () => {
    const { owner, invoice } = await createFixture();
    const cookie = await ownerCookie(owner.id);

    await request(configuredServer())
      .post(`/api/v1/billing/invoices/${invoice.id}/pay`)
      .set('Cookie', cookie)
      .expect(200);

    const payment = await prisma.payment.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });

    const [first, second] = await Promise.all([
      request(configuredServer())
        .post('/api/v1/payments/callback/azbank')
        .send({ externalRef: payment.externalRef, status: 'SUCCEEDED' }),
      request(configuredServer())
        .post('/api/v1/payments/callback/azbank')
        .send({ externalRef: payment.externalRef, status: 'SUCCEEDED' }),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    const finalPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
    });
    expect(finalPayment.status).toBe(PaymentStatus.SUCCEEDED);

    // Exactly one of the two deliveries actually applied the effect chain.
    const auditRows = await prisma.auditLog.findMany({
      where: { action: 'payment.callback', targetId: payment.id },
    });
    expect(auditRows).toHaveLength(1);
  });

  it('returns 404 for a callback with no matching payment', async () => {
    await request(configuredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: 'no-such-ref', status: 'SUCCEEDED' })
      .expect(404);
  });

  it('returns 503 for a callback while the provider is unconfigured', async () => {
    await request(unconfiguredServer())
      .post('/api/v1/payments/callback/azbank')
      .send({ externalRef: 'whatever', status: 'SUCCEEDED' })
      .expect(503);
  });
});
