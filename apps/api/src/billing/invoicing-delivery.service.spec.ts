import { Test, TestingModule } from '@nestjs/testing';
import { addHours } from 'date-fns';
import { Plan, Subscription, SubscriptionStatus } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { MailerService } from '../notifications/mailer.service';
import { billingDateForMonth } from './billing-math';
import { InvoicePdfService } from './invoice-pdf.service';
import { InvoicingServiceWithDelivery } from './invoicing-delivery.service';

const TEST_PREFIX = 'billing-delivery-test';

describe('InvoicingServiceWithDelivery', () => {
  let service: InvoicingServiceWithDelivery;
  let prisma: PrismaService;
  let pdfRender: jest.Mock;
  let mailerSend: jest.Mock;
  let counter = 0;

  beforeAll(async () => {
    pdfRender = jest
      .fn()
      .mockResolvedValue('storage/invoices/biz/INV-2026-000001.pdf');
    mailerSend = jest.fn().mockResolvedValue(undefined);

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        InvoicingServiceWithDelivery,
        PrismaService,
        { provide: APP_CONFIG, useValue: { VAT_PERCENT: 0 } as EnvConfig },
        { provide: InvoicePdfService, useValue: { render: pdfRender } },
        { provide: MailerService, useValue: { send: mailerSend } },
      ],
    }).compile();

    service = moduleRef.get(InvoicingServiceWithDelivery);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
    await purgeTestData();
  });

  afterEach(async () => {
    pdfRender.mockClear();
    mailerSend.mockClear();
    await purgeTestData();
  });

  afterAll(async () => {
    await purgeTestData();
    await prisma.$disconnect();
  });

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
      await prisma.subscription.deleteMany({ where: { id: { in: subIds } } });
    }
    if (businessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  async function createFixture(overrides: {
    plan?: Plan;
    trialEndsAt: Date;
    billingAnchorDay: number;
    status?: SubscriptionStatus;
    ownerEmail?: string;
  }): Promise<Subscription> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: overrides.ownerEmail ?? `${tag}@rezerval.az`,
        fullName: 'Delivery Test Owner',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: 'ru',
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Delivery Test Business',
        legalName: 'Delivery Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Delivery Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });

    return prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: overrides.plan ?? 'STANDARD',
        trialEndsAt: overrides.trialEndsAt,
        billingAnchorDay: overrides.billingAnchorDay,
        status: overrides.status ?? 'ACTIVE',
        currentPeriodEnd: new Date('2020-02-01T00:00:00Z'),
      },
    });
  }

  const JULY_15_2026 = addHours(billingDateForMonth(15, 2026, 6), 5);
  const LONG_PAST = new Date('2020-01-01T00:00:00Z');

  it('renders the PDF and emails the owner after a real invoice is created', async () => {
    const ownerEmail = `${TEST_PREFIX}-owner-${Date.now()}@rezerval.az`;
    await createFixture({
      trialEndsAt: LONG_PAST,
      billingAnchorDay: 15,
      ownerEmail,
    });

    await service.runDaily(JULY_15_2026);

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: {
        subscription: { business: { publicName: 'Delivery Test Business' } },
      },
      orderBy: { issuedAt: 'desc' },
    });

    expect(pdfRender).toHaveBeenCalledWith(invoice.id);
    expect(mailerSend).toHaveBeenCalledTimes(1);

    const [to, type, locale, params, related] = mailerSend.mock.calls[0];
    expect(to).toBe(ownerEmail);
    expect(type).toBe('invoice_issued');
    expect(locale).toBe('ru');
    expect(params).toMatchObject({
      invoiceNumber: invoice.number,
      plan: 'STANDARD',
      amount: '30.00 AZN',
      status: 'UNPAID',
    });
    expect(related).toEqual({ invoiceId: invoice.id });
  });

  it('does not throw when PDF rendering fails -- the invoice stays committed', async () => {
    pdfRender.mockRejectedValueOnce(new Error('chromium exploded'));

    await createFixture({ trialEndsAt: LONG_PAST, billingAnchorDay: 16 });

    const result = await service.runDaily(
      addHours(billingDateForMonth(16, 2026, 6), 5),
    );

    expect(result.created).toBeGreaterThanOrEqual(1);
    // Mailer must never be reached once the PDF step throws.
    expect(mailerSend).not.toHaveBeenCalled();

    const invoice = await prisma.invoice.findFirstOrThrow({
      where: {
        subscription: { business: { publicName: 'Delivery Test Business' } },
      },
      orderBy: { issuedAt: 'desc' },
    });
    expect(invoice).toBeTruthy(); // the invoice itself committed fine
  });

  it('does not throw when the mailer fails', async () => {
    mailerSend.mockRejectedValueOnce(new Error('smtp down'));

    await createFixture({ trialEndsAt: LONG_PAST, billingAnchorDay: 17 });

    await expect(
      service.runDaily(addHours(billingDateForMonth(17, 2026, 6), 5)),
    ).resolves.toEqual(
      expect.objectContaining({ created: expect.any(Number) }),
    );
  });
});
