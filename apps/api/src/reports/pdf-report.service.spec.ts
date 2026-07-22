import { promises as fs } from 'fs';
import * as path from 'path';
import { Test, TestingModule } from '@nestjs/testing';
import type { Business, Locale, Service, StaffMember } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { HtmlToPdfService } from '../core/html-to-pdf.service';
import { PrismaService } from '../core/prisma.service';
import { PdfReportService } from './pdf-report.service';

const TEST_PREFIX = 'pdf-report-test';
const TEST_STORAGE_DIR = path.join('storage', 'test-tmp', TEST_PREFIX);

describe('PdfReportService', () => {
  let service: PdfReportService;
  let htmlToPdf: HtmlToPdfService;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        PdfReportService,
        HtmlToPdfService,
        PrismaService,
        {
          provide: APP_CONFIG,
          useValue: { STORAGE_DIR: TEST_STORAGE_DIR } as EnvConfig,
        },
      ],
    }).compile();

    service = moduleRef.get(PdfReportService);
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
      select: { id: true, ownerId: true },
    });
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
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    }
    if (ownerIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } });
    }
  }

  interface Fixture {
    business: Business;
    haircut: Service;
    anar: StaffMember;
  }

  async function createFixture(): Promise<Fixture> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}-owner@rezerval.az`,
        fullName: 'PDF Report Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'PDF Report Test Business',
        legalName: 'PDF Report Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'PDF Report Test Owner',
        phone: '+994501112233',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });
    const haircut = await prisma.service.create({
      data: {
        businessId: business.id,
        nameAz: 'Saç kəsimi',
        durationMin: 30,
        priceAzn: '20.00',
      },
    });
    const anar = await prisma.staffMember.create({
      data: { businessId: business.id, name: 'Anar' },
    });

    return { business, haircut, anar };
  }

  async function seedBookings(f: Fixture): Promise<void> {
    const statuses: { status: string; startsAt: string }[] = [
      { status: 'COMPLETED', startsAt: '2026-01-05T06:00:00.000Z' },
      { status: 'COMPLETED', startsAt: '2026-01-06T06:00:00.000Z' },
      { status: 'NO_SHOW', startsAt: '2026-01-07T06:00:00.000Z' },
      { status: 'PENDING', startsAt: '2026-01-08T06:00:00.000Z' },
    ];
    for (const s of statuses) {
      await prisma.booking.create({
        data: {
          businessId: f.business.id,
          serviceId: f.haircut.id,
          staffId: f.anar.id,
          startsAt: new Date(s.startsAt),
          endsAt: new Date(new Date(s.startsAt).getTime() + 30 * 60 * 1000),
          status: s.status as never,
          priceAzn: '20.00',
        },
      });
    }
  }

  it('produces a non-empty PDF file on disk at the documented path', async () => {
    const f = await createFixture();
    await seedBookings(f);

    const result = await service.generate({
      businessId: f.business.id,
      from: '2026-01-01',
      to: '2026-01-31',
      locale: 'az',
    });

    expect(result.filePath).toBe(
      path.join(
        TEST_STORAGE_DIR,
        'reports',
        f.business.id,
        'report_2026-01-01_2026-01-31.pdf',
      ),
    );

    const stat = await fs.stat(result.filePath);
    expect(stat.size).toBeGreaterThan(0);
    const head = await fs.readFile(result.filePath);
    expect(head.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  }, 30000);

  it('renders successfully for every supported locale', async () => {
    for (const locale of ['az', 'ru', 'en'] as Locale[]) {
      const f = await createFixture();
      await seedBookings(f);

      const result = await service.generate({
        businessId: f.business.id,
        from: '2026-01-01',
        to: '2026-01-31',
        locale,
      });

      const head = await fs.readFile(result.filePath);
      expect(head.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    }
  }, 60000);

  it('falls back gracefully (still produces a PDF) when the business has no logoPath', async () => {
    const f = await createFixture();
    expect(f.business.logoPath).toBeNull();
    await seedBookings(f);

    const result = await service.generate({
      businessId: f.business.id,
      from: '2026-01-01',
      to: '2026-01-31',
      locale: 'en',
    });
    const head = await fs.readFile(result.filePath);
    expect(head.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  }, 30000);

  it('renders successfully (no error) for an empty booking range', async () => {
    const f = await createFixture();

    const result = await service.generate({
      businessId: f.business.id,
      from: '2030-01-01',
      to: '2030-01-02',
      locale: 'az',
    });
    const head = await fs.readFile(result.filePath);
    expect(head.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  }, 30000);
});
