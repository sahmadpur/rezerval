import { promises as fs } from 'fs';
import * as path from 'path';
import { Test, TestingModule } from '@nestjs/testing';
import { Invoice, Locale, Subscription } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { HtmlToPdfService } from '../core/html-to-pdf.service';
import { PrismaService } from '../core/prisma.service';
import { billingDateForMonth } from './billing-math';
import { InvoicePdfService } from './invoice-pdf.service';

const TEST_PREFIX = 'invoice-pdf-test';
// Nested under the real `storage/` root (gitignored wholesale) so this
// throwaway test output never needs its own .gitignore entry.
const TEST_STORAGE_DIR = path.join('storage', 'test-tmp', TEST_PREFIX);

describe('InvoicePdfService', () => {
  let service: InvoicePdfService;
  let htmlToPdf: HtmlToPdfService;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        InvoicePdfService,
        HtmlToPdfService,
        PrismaService,
        {
          provide: APP_CONFIG,
          useValue: { STORAGE_DIR: TEST_STORAGE_DIR } as EnvConfig,
        },
      ],
    }).compile();

    service = moduleRef.get(InvoicePdfService);
    htmlToPdf = moduleRef.get(HtmlToPdfService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
    await purgeTestData();
  }, 30000);

  afterEach(async () => {
    await purgeTestData();
  });

  afterAll(async () => {
    await purgeTestData();
    await htmlToPdf.onModuleDestroy();
    await prisma.$disconnect();
    await fs.rm(TEST_STORAGE_DIR, { recursive: true, force: true });
  }, 30000);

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
    ownerLocale?: Locale;
    status?: 'UNPAID' | 'FREE_PERIOD' | 'PAID';
    trialEndsAt?: Date;
    createdAt?: Date;
    periodStart?: Date;
    periodEnd?: Date;
  }): Promise<{
    invoice: Invoice;
    subscription: Subscription;
    businessId: string;
  }> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}@rezerval.az`,
        fullName: 'Invoice PDF Test Owner',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: overrides.ownerLocale ?? 'az',
      },
    });

    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Invoice PDF Test Business',
        legalName: 'Invoice PDF Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Invoice PDF Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });

    const createdAt = overrides.createdAt ?? billingDateForMonth(15, 2026, 0);
    const trialEndsAt =
      overrides.trialEndsAt ?? billingDateForMonth(15, 2020, 0); // long past by default -> not in trial

    const subscription = await prisma.subscription.create({
      data: {
        businessId: business.id,
        plan: 'STANDARD',
        trialEndsAt,
        billingAnchorDay: 15,
        status: overrides.status === 'FREE_PERIOD' ? 'TRIAL' : 'ACTIVE',
        currentPeriodEnd: billingDateForMonth(15, 2026, 1),
        createdAt,
      },
    });

    const periodStart =
      overrides.periodStart ?? billingDateForMonth(15, 2026, 0);
    const periodEnd = overrides.periodEnd ?? billingDateForMonth(15, 2026, 1);

    const invoice = await prisma.invoice.create({
      data: {
        number: `INV-2026-${String(900000 + counter)}`,
        subscriptionId: subscription.id,
        periodStart,
        periodEnd,
        plan: 'STANDARD',
        amountAzn: overrides.status === 'FREE_PERIOD' ? '0.00' : '30.00',
        vatPercent: 0,
        status: overrides.status ?? 'UNPAID',
        issuedAt: periodStart,
        dueAt:
          overrides.status === 'FREE_PERIOD'
            ? null
            : billingDateForMonth(22, 2026, 0),
      },
    });

    return { invoice, subscription, businessId: business.id };
  }

  it('produces a non-empty PDF file on disk and persists pdfPath on the invoice row', async () => {
    const { invoice, businessId } = await createFixture({});

    const returnedPath = await service.render(invoice.id);

    expect(returnedPath).toBe(
      path.join(
        TEST_STORAGE_DIR,
        'invoices',
        businessId,
        `${invoice.number}.pdf`,
      ),
    );

    const stat = await fs.stat(returnedPath);
    expect(stat.size).toBeGreaterThan(0);
    // A real PDF starts with the "%PDF-" magic bytes.
    const head = await fs.readFile(returnedPath);
    expect(head.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const updated = await prisma.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
    });
    expect(updated.pdfPath).toBe(returnedPath);
  }, 30000);

  it('renders successive invoices for different businesses into separate directories', async () => {
    const a = await createFixture({});
    const b = await createFixture({});

    const pathA = await service.render(a.invoice.id);
    const pathB = await service.render(b.invoice.id);

    expect(pathA).not.toBe(pathB);
    expect(path.dirname(pathA)).toContain(a.businessId);
    expect(path.dirname(pathB)).toContain(b.businessId);
  }, 30000);
});
