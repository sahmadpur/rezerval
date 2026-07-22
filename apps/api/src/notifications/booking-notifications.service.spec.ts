import { Locale, Prisma } from '@prisma/client';
import type { BookingStatus } from '@prisma/client';
import type { Clock } from '../businesses/clock';
import type { PrismaService } from '../core/prisma.service';
import type { MailerService } from './mailer.service';
import { BookingNotificationsService } from './booking-notifications.service';
import { reminderJobId } from './reminder.processor';
import type { BookingWithContext } from './booking-email-params.util';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-08-01T00:00:00.000Z');

function makeBooking(
  overrides: Partial<{
    id: string;
    status: BookingStatus;
    startsAt: Date;
    customer: BookingWithContext['customer'];
    ownerLocale: Locale;
  }> = {},
): BookingWithContext {
  const ownerLocale = overrides.ownerLocale ?? Locale.az;
  const customer =
    overrides.customer !== undefined
      ? overrides.customer
      : {
          id: 'user_customer',
          email: 'customer@rezerval.az',
          passwordHash: null,
          googleId: null,
          fullName: 'Customer',
          phone: null,
          dateOfBirth: null,
          gender: null,
          finEncrypted: null,
          preferredLanguage: Locale.az,
          roles: ['CUSTOMER'],
          profileComplete: true,
          isDisabled: false,
          createdAt: NOW,
          updatedAt: NOW,
        };

  return {
    id: overrides.id ?? 'booking_1',
    businessId: 'business_1',
    serviceId: 'service_1',
    staffId: null,
    customerId: customer?.id ?? null,
    walkInName: customer ? null : 'Walk-in Customer',
    walkInPhone: customer ? null : '+994501112233',
    startsAt:
      overrides.startsAt ?? new Date(NOW.getTime() + 10 * 24 * 60 * 60 * 1000),
    endsAt: new Date(
      (
        overrides.startsAt ?? new Date(NOW.getTime() + 10 * 24 * 60 * 60 * 1000)
      ).getTime() +
        30 * 60 * 1000,
    ),
    status: overrides.status ?? 'CONFIRMED',
    priceAzn: new Prisma.Decimal('15.00'),
    finProvidedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    business: {
      id: 'business_1',
      ownerId: 'user_owner',
      slug: 'test-salon',
      publicName: 'Test Salon',
      legalName: 'Test Salon MMC',
      voen: '1234567890',
      legalForm: 'MMC',
      category: 'BARBER',
      contactFullName: 'Owner',
      phone: '+994501234567',
      email: 'biz@rezerval.az',
      city: 'Baku',
      street: 'Test street 1',
      lat: null,
      lng: null,
      logoPath: null,
      descriptionAz: null,
      descriptionRu: null,
      descriptionEn: null,
      requireCustomerFin: false,
      autoConfirmBookings: true,
      cancellationPolicyHours: 2,
      status: 'ACTIVE',
      isTestAccount: false,
      createdAt: NOW,
      updatedAt: NOW,
      owner: {
        id: 'user_owner',
        email: 'owner@rezerval.az',
        passwordHash: null,
        googleId: null,
        fullName: 'Owner',
        phone: null,
        dateOfBirth: null,
        gender: null,
        finEncrypted: null,
        preferredLanguage: ownerLocale,
        roles: ['BUSINESS_OWNER'],
        profileComplete: true,
        isDisabled: false,
        createdAt: NOW,
        updatedAt: NOW,
      },
    },
    service: {
      id: 'service_1',
      businessId: 'business_1',
      nameAz: 'Saç kəsimi',
      nameRu: null,
      nameEn: null,
      durationMin: 30,
      priceAzn: new Prisma.Decimal('15.00'),
      bufferMin: 0,
      isActive: true,
    },
    staffMember: null,
    customer,
  } as BookingWithContext;
}

describe('BookingNotificationsService (unit, mocked deps)', () => {
  let prisma: {
    booking: { findUniqueOrThrow: jest.Mock };
    notification: { findFirst: jest.Mock };
  };
  let mailer: { send: jest.Mock };
  let queue: { add: jest.Mock; remove: jest.Mock };
  let clock: Clock;
  let service: BookingNotificationsService;

  beforeEach(() => {
    prisma = {
      booking: { findUniqueOrThrow: jest.fn() },
      notification: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    mailer = { send: jest.fn().mockResolvedValue(undefined) };
    queue = {
      add: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(0),
    };
    clock = { now: () => NOW };
    service = new BookingNotificationsService(
      prisma as unknown as PrismaService,
      mailer as unknown as MailerService,
      queue as never,
      clock,
    );
  });

  describe('reminder-queue failure isolation', () => {
    it('onCreated still sends the confirmation email and completes when queue.add throws', async () => {
      const booking = makeBooking();
      prisma.booking.findUniqueOrThrow.mockResolvedValue(booking);
      queue.add.mockRejectedValue(new Error('redis unreachable'));

      await expect(service.onCreated(booking.id)).resolves.toBeUndefined();

      expect(mailer.send).toHaveBeenCalledWith(
        booking.customer?.email,
        'booking_confirmed',
        Locale.az,
        expect.any(Object),
        { bookingId: booking.id },
      );
      expect(queue.add).toHaveBeenCalledTimes(1);
    });

    it('onStatusChange(-> CANCELLED_BY_CUSTOMER) still notifies the owner and completes when queue.remove throws', async () => {
      const booking = makeBooking({
        status: 'CANCELLED_BY_CUSTOMER',
        ownerLocale: Locale.ru,
      });
      prisma.booking.findUniqueOrThrow.mockResolvedValue(booking);
      queue.remove.mockRejectedValue(new Error('redis unreachable'));

      await expect(
        service.onStatusChange(
          booking.id,
          'CONFIRMED',
          'CANCELLED_BY_CUSTOMER',
        ),
      ).resolves.toBeUndefined();

      expect(mailer.send).toHaveBeenCalledWith(
        booking.business.owner.email,
        'booking_cancelled_business',
        Locale.ru,
        expect.any(Object),
        { bookingId: booking.id },
      );
      expect(queue.remove).toHaveBeenCalledWith(reminderJobId(booking.id));
    });
  });

  describe('24h reminder-scheduling boundary', () => {
    it('schedules no job when startsAt is exactly 24h from now (delay === 0)', async () => {
      const booking = makeBooking({
        startsAt: new Date(NOW.getTime() + TWENTY_FOUR_HOURS_MS),
      });
      prisma.booking.findUniqueOrThrow.mockResolvedValue(booking);

      await service.onCreated(booking.id);

      expect(queue.add).not.toHaveBeenCalled();
    });

    it('schedules a job when startsAt is 24h + 1ms from now (delay === 1)', async () => {
      const booking = makeBooking({
        startsAt: new Date(NOW.getTime() + TWENTY_FOUR_HOURS_MS + 1),
      });
      prisma.booking.findUniqueOrThrow.mockResolvedValue(booking);

      await service.onCreated(booking.id);

      expect(queue.add).toHaveBeenCalledWith(
        'send-reminder',
        { bookingId: booking.id },
        { jobId: reminderJobId(booking.id), delay: 1 },
      );
    });
  });
});
