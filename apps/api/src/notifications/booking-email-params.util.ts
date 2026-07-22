import type { Locale, Prisma } from '@prisma/client';
import { formatInTimeZone } from 'date-fns-tz';
import { pickLocalized } from '@rezerval/shared';

const TIME_ZONE = 'Asia/Baku';

/**
 * Shape both `BookingNotificationsService` and `ReminderProcessor` load a
 * booking in -- everything either needs to build a booking email's params
 * (business/service/staff names, the owner's email/language) or to decide
 * who to notify (the customer, if any).
 */
export const bookingEmailInclude = {
  business: { include: { owner: true } },
  service: true,
  staffMember: true,
  customer: true,
} satisfies Prisma.BookingInclude;

export type BookingWithContext = Prisma.BookingGetPayload<{
  include: typeof bookingEmailInclude;
}>;

/** Params shared by every booking-lifecycle email template. */
export type BookingEmailParams = {
  businessName: string;
  serviceName: string;
  /** `dd.MM.yyyy`, Asia/Baku. */
  date: string;
  /** `HH:mm`, Asia/Baku. */
  time: string;
  staffName?: string;
};

/**
 * Builds the params common to every booking email template, localizing the
 * service name to `locale` via `pickLocalized` (business names have no
 * per-locale variants -- `Business.publicName` is used as-is, see
 * `schema.prisma`). Date/time are always rendered in Asia/Baku regardless of
 * `locale` (Global Constraints: all business logic timezone is Asia/Baku).
 */
export function buildBookingEmailParams(
  booking: BookingWithContext,
  locale: Locale,
): BookingEmailParams {
  const params: BookingEmailParams = {
    businessName: booking.business.publicName,
    serviceName: pickLocalized(
      {
        az: booking.service.nameAz,
        ru: booking.service.nameRu,
        en: booking.service.nameEn,
      },
      locale,
    ),
    date: formatInTimeZone(booking.startsAt, TIME_ZONE, 'dd.MM.yyyy'),
    time: formatInTimeZone(booking.startsAt, TIME_ZONE, 'HH:mm'),
  };
  if (booking.staffMember) {
    params.staffName = booking.staffMember.name;
  }
  return params;
}

/** Display name for the person who booked -- the registered customer's full
 * name, or the walk-in name recorded at booking time. Used only in
 * owner-facing templates (a walk-in has no email of its own to be shown
 * its own name in). */
export function customerDisplayName(booking: BookingWithContext): string {
  return booking.customer?.fullName ?? booking.walkInName ?? '';
}
