import { Test, TestingModule } from '@nestjs/testing';
import type { Job } from 'bullmq';
import type { Business, Service, StaffMember, User } from '@prisma/client';
import { Locale } from '@prisma/client';
import { PrismaService } from '../core/prisma.service';
import { APP_CONFIG, type EnvConfig } from '../core/config';
import { MailerService } from './mailer.service';
import { ReminderProcessor, type ReminderJobData } from './reminder.processor';

const TEST_PREFIX = 'reminder-proc-test';

const baseConfig: EnvConfig = {
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  REDIS_URL: process.env.REDIS_URL ?? '',
  API_PORT: 3001,
  WEB_ORIGIN: 'http://localhost:3000',
  API_ORIGIN: 'http://localhost:3001',
  SMTP_HOST: '',
  SMTP_PORT: undefined,
  SMTP_USER: '',
  SMTP_PASS: '',
  SMTP_FROM: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  VAT_PERCENT: 0,
  STORAGE_DIR: './storage',
  AZBANK_API_KEY: '',
};

function fakeJob(bookingId: string): Job<ReminderJobData> {
  return { data: { bookingId } } as Job<ReminderJobData>;
}

describe('ReminderProcessor', () => {
  let processor: ReminderProcessor;
  let prisma: PrismaService;
  let counter = 0;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        ReminderProcessor,
        MailerService,
        PrismaService,
        { provide: APP_CONFIG, useValue: baseConfig },
      ],
    }).compile();

    processor = moduleRef.get(ReminderProcessor);
    prisma = moduleRef.get(PrismaService);
    await prisma.$connect();
  });

  afterAll(async () => {
    await purge();
    await prisma.$disconnect();
  });

  async function purge(): Promise<void> {
    await prisma.notification.deleteMany({
      where: { recipientEmail: { contains: TEST_PREFIX } },
    });
    await prisma.booking.deleteMany({
      where: { business: { slug: { startsWith: TEST_PREFIX } } },
    });
    await prisma.service.deleteMany({
      where: { business: { slug: { startsWith: TEST_PREFIX } } },
    });
    await prisma.business.deleteMany({
      where: { slug: { startsWith: TEST_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_PREFIX } },
    });
  }

  async function createFixture(
    customerLocale: Locale,
    bookingStatus: 'CONFIRMED' | 'CANCELLED_BY_CUSTOMER' = 'CONFIRMED',
  ): Promise<{
    owner: User;
    business: Business;
    service: Service;
    staff: StaffMember;
    customer: User;
    bookingId: string;
  }> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}-owner@rezerval.az`,
        fullName: 'Owner',
        roles: ['BUSINESS_OWNER'],
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Reminder Test Salon',
        legalName: 'Reminder Test Salon MMC',
        voen: '1234567890',
        legalForm: 'MMC',
        category: 'BARBER',
        contactFullName: 'Owner',
        phone: '+994501234567',
        email: `${tag}-biz@rezerval.az`,
        city: 'Baku',
        street: 'Test street 1',
      },
    });
    const service = await prisma.service.create({
      data: {
        businessId: business.id,
        nameAz: 'Saç kəsimi',
        durationMin: 30,
        priceAzn: '15.00',
      },
    });
    const staff = await prisma.staffMember.create({
      data: { businessId: business.id, name: 'Aysel' },
    });
    const customer = await prisma.user.create({
      data: {
        email: `${tag}-customer@rezerval.az`,
        fullName: 'Customer',
        preferredLanguage: customerLocale,
        roles: ['CUSTOMER'],
      },
    });
    const booking = await prisma.booking.create({
      data: {
        businessId: business.id,
        serviceId: service.id,
        staffId: staff.id,
        customerId: customer.id,
        startsAt: new Date('2026-09-01T10:00:00Z'),
        endsAt: new Date('2026-09-01T10:30:00Z'),
        status: bookingStatus,
        priceAzn: '15.00',
      },
    });

    return { owner, business, service, staff, customer, bookingId: booking.id };
  }

  it('sends the reminder email in the customer language for a still-CONFIRMED booking', async () => {
    const { bookingId } = await createFixture(Locale.az);

    await processor.process(fakeJob(bookingId));

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_reminder' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].language).toBe(Locale.az);
  });

  it('skips (sends nothing) when the booking is no longer CONFIRMED at fire time', async () => {
    const { bookingId } = await createFixture(
      Locale.az,
      'CANCELLED_BY_CUSTOMER',
    );

    await processor.process(fakeJob(bookingId));

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_reminder' },
    });
    expect(rows).toHaveLength(0);
  });

  it('dedupes: processing the same booking twice sends only one reminder', async () => {
    const { bookingId } = await createFixture(Locale.ru);

    await processor.process(fakeJob(bookingId));
    await processor.process(fakeJob(bookingId));

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_reminder' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].language).toBe(Locale.ru);
  });
});
