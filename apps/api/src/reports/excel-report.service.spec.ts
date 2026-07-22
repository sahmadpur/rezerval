import { promises as fs } from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';
import { Test, TestingModule } from '@nestjs/testing';
import type { Business, Service, StaffMember, User } from '@prisma/client';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { PrismaService } from '../core/prisma.service';
import { ExcelReportService } from './excel-report.service';

const TEST_PREFIX = 'excel-report-test';
const TEST_STORAGE_DIR = path.join('storage', 'test-tmp', TEST_PREFIX);

describe('ExcelReportService', () => {
  let service: ExcelReportService;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        ExcelReportService,
        PrismaService,
        {
          provide: APP_CONFIG,
          useValue: { STORAGE_DIR: TEST_STORAGE_DIR } as EnvConfig,
        },
      ],
    }).compile();

    service = moduleRef.get(ExcelReportService);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
    await purgeTestData();
  }, 30000);

  afterEach(async () => {
    await purgeTestData();
  });

  afterAll(async () => {
    await purgeTestData();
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
    beard: Service;
    anar: StaffMember;
    customer: User;
  }

  async function createFixture(): Promise<Fixture> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}-owner@rezerval.az`,
        fullName: 'Excel Report Test Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Excel Report Test Business',
        legalName: 'Excel Report Test Business MMC',
        voen: '1112223334',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Excel Report Test Owner',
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
    const beard = await prisma.service.create({
      data: {
        businessId: business.id,
        nameAz: 'Saqqal',
        durationMin: 20,
        priceAzn: '10.00',
      },
    });
    const anar = await prisma.staffMember.create({
      data: { businessId: business.id, name: 'Anar' },
    });
    const customer = await prisma.user.create({
      data: {
        email: `${tag}-cust@rezerval.az`,
        fullName: 'Vüqar Məmmədov',
        phone: '+994551234567',
        roles: ['CUSTOMER'],
      },
    });

    return { business, haircut, beard, anar, customer };
  }

  async function booking(
    f: Fixture,
    overrides: {
      service?: Service;
      staffId?: string | null;
      status?:
        | 'PENDING'
        | 'CONFIRMED'
        | 'COMPLETED'
        | 'CANCELLED_BY_CUSTOMER'
        | 'CANCELLED_BY_BUSINESS'
        | 'NO_SHOW';
      startsAt: Date;
      priceAzn: string;
      customerId?: string | null;
      walkInName?: string;
      walkInPhone?: string;
    },
  ) {
    const service = overrides.service ?? f.haircut;
    return prisma.booking.create({
      data: {
        businessId: f.business.id,
        serviceId: service.id,
        staffId: overrides.staffId ?? f.anar.id,
        customerId: overrides.customerId ?? null,
        walkInName: overrides.walkInName,
        walkInPhone: overrides.walkInPhone,
        startsAt: overrides.startsAt,
        endsAt: new Date(overrides.startsAt.getTime() + 30 * 60 * 1000),
        status: overrides.status ?? 'CONFIRMED',
        priceAzn: overrides.priceAzn,
      },
    });
  }

  it('generates a workbook with the correct row count, cell values, summary totals, and walk-in name rendering', async () => {
    const f = await createFixture();

    // In-range bookings (2026-01-05 .. 2026-01-06):
    await booking(f, {
      startsAt: new Date('2026-01-05T06:00:00.000Z'), // Baku 10:00
      status: 'COMPLETED',
      priceAzn: '20.00',
      customerId: f.customer.id,
    });
    await booking(f, {
      service: f.beard,
      startsAt: new Date('2026-01-06T07:00:00.000Z'), // Baku 11:00
      status: 'COMPLETED',
      priceAzn: '10.00',
      walkInName: 'Walk-in Rashad',
      walkInPhone: '+994557778899',
      customerId: null,
    });
    await booking(f, {
      startsAt: new Date('2026-01-06T09:00:00.000Z'),
      status: 'NO_SHOW',
      priceAzn: '20.00',
      customerId: f.customer.id,
    });
    // Out-of-range booking (must be excluded).
    await booking(f, {
      startsAt: new Date('2026-02-01T06:00:00.000Z'),
      status: 'COMPLETED',
      priceAzn: '20.00',
      customerId: f.customer.id,
    });

    const result = await service.generate({
      businessId: f.business.id,
      from: '2026-01-05',
      to: '2026-01-06',
      locale: 'az',
    });

    expect(result.filePath).toBe(
      path.join(
        TEST_STORAGE_DIR,
        'reports',
        f.business.id,
        'report_2026-01-05_2026-01-06.xlsx',
      ),
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(result.filePath);

    const appointments = workbook.getWorksheet('Appointments');
    expect(appointments).toBeDefined();
    // Header row + 3 in-range bookings (the 2026-02-01 one is excluded).
    expect(appointments!.rowCount).toBe(4);

    const headerRow = appointments!.getRow(1).values as unknown[];
    expect(headerRow.slice(1)).toEqual([
      'Date',
      'Time',
      'Service',
      'Staff',
      'Customer',
      'Phone',
      'Status',
      'Price (AZN)',
    ]);

    // Row 2: the first (earliest startsAt) booking -- the registered
    // customer's completed haircut.
    const row2 = appointments!.getRow(2).values as unknown[];
    expect(row2.slice(1)).toEqual([
      '05.01.2026',
      '10:00',
      'Saç kəsimi',
      'Anar',
      'Vüqar Məmmədov',
      '+994551234567',
      'COMPLETED',
      20,
    ]);

    // Row 3: the walk-in's completed beard trim -- walk-in name/phone used
    // in place of a registered customer.
    const row3 = appointments!.getRow(3).values as unknown[];
    expect(row3.slice(1)).toEqual([
      '06.01.2026',
      '11:00',
      'Saqqal',
      'Anar',
      'Walk-in Rashad',
      '+994557778899',
      'COMPLETED',
      10,
    ]);

    const summary = workbook.getWorksheet('Summary');
    expect(summary).toBeDefined();
    const summaryText = summary!
      .getSheetValues()
      .flat()
      .filter((v): v is string | number => v !== undefined && v !== null)
      .map(String);

    // Revenue: COMPLETED-only = 20.00 (haircut) + 10.00 (beard) = 30.00;
    // the NO_SHOW booking's 20.00 must NOT be counted.
    expect(summaryText).toContain('30');
    expect(
      summaryText.some((v) => v.toLowerCase().includes('completed only')),
    ).toBe(true);
    // By-status section includes both statuses present in range.
    expect(summaryText).toContain('COMPLETED');
    expect(summaryText).toContain('NO_SHOW');
    // By-service section includes both services.
    expect(summaryText).toContain('Saç kəsimi');
    expect(summaryText).toContain('Saqqal');
  }, 30000);

  it('writes the file to storage/reports/<businessId>/report_<from>_<to>.xlsx and produces a re-openable workbook for an empty range', async () => {
    const f = await createFixture();

    const result = await service.generate({
      businessId: f.business.id,
      from: '2030-01-01',
      to: '2030-01-02',
      locale: 'az',
    });

    const stat = await fs.stat(result.filePath);
    expect(stat.size).toBeGreaterThan(0);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(result.filePath);
    const appointments = workbook.getWorksheet('Appointments');
    // Header row only.
    expect(appointments!.rowCount).toBe(1);
  }, 30000);
});
