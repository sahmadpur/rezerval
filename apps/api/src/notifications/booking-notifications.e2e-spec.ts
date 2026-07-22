import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import type { Business, Service, StaffMember, User } from '@prisma/client';
import { Locale } from '@prisma/client';
import { AppModule } from '../app.module';
import { CLOCK, type Clock } from '../businesses/clock';
import { PrismaService } from '../core/prisma.service';
import {
  BOOKING_NOTIFICATIONS,
  type BookingNotifications,
} from './booking-notifications.service';
import {
  REMINDERS_QUEUE,
  reminderJobId,
  type ReminderJobData,
} from './reminder.processor';

const TEST_PREFIX = 'booking-notif-e2e-test';
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/**
 * Exercises the real `BookingNotificationsService` binding (Task 3.3) --
 * unlike `bookings.e2e-spec.ts`, which overrides `BOOKING_NOTIFICATIONS`
 * with a mock to keep Task 3.2's booking-flow tests independent of this
 * one, this suite deliberately leaves that binding untouched and calls
 * `onCreated`/`onStatusChange` directly against booking rows created via
 * Prisma -- exercising the notification contract in isolation from
 * `BookingsService`.
 */
describe('BookingNotificationsService (e2e)', () => {
  let app: TestingModule;
  let prisma: PrismaService;
  let notifications: BookingNotifications;
  let queue: Queue<ReminderJobData>;
  let clock: { current: Date };
  let counter = 0;

  beforeAll(async () => {
    clock = { current: new Date('2026-08-01T00:00:00.000Z') };
    const fixedClock: Clock = { now: () => clock.current };

    app = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CLOCK)
      .useValue(fixedClock)
      .compile();

    prisma = app.get(PrismaService);
    notifications = app.get(BOOKING_NOTIFICATIONS);
    queue = app.get(getQueueToken(REMINDERS_QUEUE));

    await purge();
  });

  afterAll(async () => {
    await purge();
    await app.close();
  });

  async function purge(): Promise<void> {
    await queue.obliterate({ force: true }).catch(() => undefined);
    await prisma.notification.deleteMany({
      where: { recipientEmail: { contains: TEST_PREFIX } },
    });
    await prisma.booking.deleteMany({
      where: { business: { slug: { startsWith: TEST_PREFIX } } },
    });
    await prisma.service.deleteMany({
      where: { business: { slug: { startsWith: TEST_PREFIX } } },
    });
    await prisma.staffMember.deleteMany({
      where: { business: { slug: { startsWith: TEST_PREFIX } } },
    });
    await prisma.business.deleteMany({
      where: { slug: { startsWith: TEST_PREFIX } },
    });
    await prisma.user.deleteMany({
      where: { email: { contains: TEST_PREFIX } },
    });
  }

  type Fixture = {
    owner: User;
    business: Business;
    service: Service;
    staff: StaffMember;
    customer: User | null;
  };

  async function createFixture(opts: {
    ownerLocale?: Locale;
    customerLocale?: Locale;
    walkIn?: boolean;
  }): Promise<Fixture> {
    counter += 1;
    const tag = `${TEST_PREFIX}-${Date.now()}-${counter}`;

    const owner = await prisma.user.create({
      data: {
        email: `${tag}-owner@rezerval.az`,
        fullName: 'Owner',
        roles: ['BUSINESS_OWNER'],
        preferredLanguage: opts.ownerLocale ?? Locale.az,
      },
    });
    const business = await prisma.business.create({
      data: {
        ownerId: owner.id,
        slug: tag,
        publicName: 'Notif Test Salon',
        legalName: 'Notif Test Salon MMC',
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

    let customer: User | null = null;
    if (!opts.walkIn) {
      customer = await prisma.user.create({
        data: {
          email: `${tag}-customer@rezerval.az`,
          fullName: 'Customer',
          preferredLanguage: opts.customerLocale ?? Locale.az,
          roles: ['CUSTOMER'],
        },
      });
    }

    return { owner, business, service, staff, customer };
  }

  async function createBooking(
    fixture: Fixture,
    status: 'PENDING' | 'CONFIRMED',
    startsAt: Date,
  ): Promise<string> {
    const booking = await prisma.booking.create({
      data: {
        businessId: fixture.business.id,
        serviceId: fixture.service.id,
        staffId: fixture.staff.id,
        customerId: fixture.customer?.id,
        walkInName: fixture.customer ? undefined : 'Walk-in Customer',
        walkInPhone: fixture.customer ? undefined : '+994501112233',
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60 * 1000),
        status,
        priceAzn: '15.00',
      },
    });
    return booking.id;
  }

  it('onCreated(CONFIRMED): sends booking_confirmed to the customer and schedules a reminder at startsAt-24h', async () => {
    const fixture = await createFixture({ customerLocale: Locale.az });
    const startsAt = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);

    await notifications.onCreated(bookingId);

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_confirmed' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].recipientEmail).toBe(fixture.customer?.email);
    expect(rows[0].language).toBe(Locale.az);

    const jobId = reminderJobId(bookingId);
    const job = await queue.getJob(jobId);
    expect(job).toBeDefined();
    const expectedDelay =
      startsAt.getTime() - TWENTY_FOUR_HOURS_MS - clock.current.getTime();
    expect(job?.opts.delay).toBe(expectedDelay);

    const delayed = await queue.getDelayed();
    expect(delayed.some((j) => j.id === jobId)).toBe(true);
  });

  it('onCreated(CONFIRMED) with startsAt <24h away: sends confirmation but schedules no reminder job', async () => {
    const fixture = await createFixture({ customerLocale: Locale.az });
    const startsAt = new Date(clock.current.getTime() + 5 * 60 * 60 * 1000); // 5h away
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);

    await notifications.onCreated(bookingId);

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_confirmed' },
    });
    expect(rows).toHaveLength(1);

    const job = await queue.getJob(reminderJobId(bookingId));
    expect(job).toBeUndefined();
  });

  it('onCreated(PENDING): notifies the owner (booking_request_owner), sends no customer email, schedules no reminder', async () => {
    const fixture = await createFixture({
      ownerLocale: Locale.ru,
      customerLocale: Locale.az,
    });
    const startsAt = new Date(
      clock.current.getTime() + 3 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'PENDING', startsAt);

    await notifications.onCreated(bookingId);

    const ownerRows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_request_owner' },
    });
    expect(ownerRows).toHaveLength(1);
    expect(ownerRows[0].recipientEmail).toBe(fixture.owner.email);
    expect(ownerRows[0].language).toBe(Locale.ru);

    const confirmedRows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_confirmed' },
    });
    expect(confirmedRows).toHaveLength(0);

    const job = await queue.getJob(reminderJobId(bookingId));
    expect(job).toBeUndefined();
  });

  it('onStatusChange(PENDING -> CONFIRMED): sends confirmation and schedules the reminder', async () => {
    const fixture = await createFixture({ customerLocale: Locale.en });
    const startsAt = new Date(
      clock.current.getTime() + 5 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'PENDING', startsAt);
    await notifications.onCreated(bookingId); // owner request first, as BookingsService would trigger

    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'CONFIRMED' },
    });
    await notifications.onStatusChange(bookingId, 'PENDING', 'CONFIRMED');

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_confirmed' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].language).toBe(Locale.en);

    const job = await queue.getJob(reminderJobId(bookingId));
    expect(job).toBeDefined();
  });

  it('onStatusChange(-> CANCELLED_BY_CUSTOMER): notifies the owner and removes the pending reminder job', async () => {
    const fixture = await createFixture({
      ownerLocale: Locale.ru,
      customerLocale: Locale.az,
    });
    const startsAt = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);
    await notifications.onCreated(bookingId);
    expect(await queue.getJob(reminderJobId(bookingId))).toBeDefined();

    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED_BY_CUSTOMER' },
    });
    await notifications.onStatusChange(
      bookingId,
      'CONFIRMED',
      'CANCELLED_BY_CUSTOMER',
    );

    const rows = await prisma.notification.findMany({
      where: {
        relatedBookingId: bookingId,
        type: 'booking_cancelled_business',
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].recipientEmail).toBe(fixture.owner.email);
    expect(rows[0].language).toBe(Locale.ru);

    expect(await queue.getJob(reminderJobId(bookingId))).toBeUndefined();
  });

  it('onStatusChange(-> CANCELLED_BY_BUSINESS): notifies the customer and removes the pending reminder job', async () => {
    const fixture = await createFixture({ customerLocale: Locale.az });
    const startsAt = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);
    await notifications.onCreated(bookingId);
    expect(await queue.getJob(reminderJobId(bookingId))).toBeDefined();

    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED_BY_BUSINESS' },
    });
    await notifications.onStatusChange(
      bookingId,
      'CONFIRMED',
      'CANCELLED_BY_BUSINESS',
    );

    const rows = await prisma.notification.findMany({
      where: {
        relatedBookingId: bookingId,
        type: 'booking_cancelled_customer',
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].recipientEmail).toBe(fixture.customer?.email);

    expect(await queue.getJob(reminderJobId(bookingId))).toBeUndefined();
  });

  it('walk-in bookings: onCreated(CONFIRMED) sends no customer email and schedules no reminder', async () => {
    const fixture = await createFixture({ walkIn: true });
    const startsAt = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);

    await notifications.onCreated(bookingId);

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId },
    });
    expect(rows).toHaveLength(0);
    expect(await queue.getJob(reminderJobId(bookingId))).toBeUndefined();
  });

  it('walk-in bookings: onStatusChange(-> CANCELLED_BY_BUSINESS) sends no customer email', async () => {
    const fixture = await createFixture({ walkIn: true });
    const startsAt = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);
    await notifications.onCreated(bookingId);

    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED_BY_BUSINESS' },
    });
    await notifications.onStatusChange(
      bookingId,
      'CONFIRMED',
      'CANCELLED_BY_BUSINESS',
    );

    const rows = await prisma.notification.findMany({
      where: {
        relatedBookingId: bookingId,
        type: 'booking_cancelled_customer',
      },
    });
    expect(rows).toHaveLength(0);
  });

  it('dedupes: calling onCreated twice for the same CONFIRMED booking sends only one confirmation email', async () => {
    const fixture = await createFixture({ customerLocale: Locale.az });
    const startsAt = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const bookingId = await createBooking(fixture, 'CONFIRMED', startsAt);

    await notifications.onCreated(bookingId);
    await notifications.onCreated(bookingId);

    const rows = await prisma.notification.findMany({
      where: { relatedBookingId: bookingId, type: 'booking_confirmed' },
    });
    expect(rows).toHaveLength(1);
  });

  it('localizes each party independently: customer az, owner ru', async () => {
    const fixture = await createFixture({
      ownerLocale: Locale.ru,
      customerLocale: Locale.az,
    });
    const confirmedStart = new Date(
      clock.current.getTime() + 10 * 24 * 60 * 60 * 1000,
    );
    const confirmedId = await createBooking(
      fixture,
      'CONFIRMED',
      confirmedStart,
    );
    await notifications.onCreated(confirmedId);

    const customerRows = await prisma.notification.findMany({
      where: { relatedBookingId: confirmedId, type: 'booking_confirmed' },
    });
    expect(customerRows[0].language).toBe(Locale.az);

    const pendingStart = new Date(
      clock.current.getTime() + 3 * 24 * 60 * 60 * 1000,
    );
    const pendingId = await createBooking(fixture, 'PENDING', pendingStart);
    await notifications.onCreated(pendingId);

    const ownerRows = await prisma.notification.findMany({
      where: { relatedBookingId: pendingId, type: 'booking_request_owner' },
    });
    expect(ownerRows[0].language).toBe(Locale.ru);
  });
});
