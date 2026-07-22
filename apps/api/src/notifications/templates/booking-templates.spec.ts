import { Locale } from '@prisma/client';
import { BRAND_NAME } from '@rezerval/shared';
import { render } from './registry';
import type { BookingEmailParams } from '../booking-email-params.util';
import type { BookingOwnerEmailParams } from './booking-request-owner';

const LOCALES = [Locale.az, Locale.ru, Locale.en];

const baseParams: BookingEmailParams = {
  businessName: 'Test Salon',
  serviceName: 'Saç kəsimi',
  date: '22.07.2026',
  time: '14:30',
  staffName: 'Aysel',
};

const ownerParams: BookingOwnerEmailParams = {
  ...baseParams,
  customerName: 'Elvin Məmmədov',
};

describe('booking_confirmed template', () => {
  it('renders for all three locales with business/service/date/time/staff', () => {
    for (const locale of LOCALES) {
      const rendered = render('booking_confirmed', locale, baseParams);
      expect(rendered.html).toContain('Test Salon');
      expect(rendered.html).toContain('Saç kəsimi');
      expect(rendered.html).toContain('22.07.2026');
      expect(rendered.html).toContain('14:30');
      expect(rendered.html).toContain('Aysel');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('omits the staff line when staffName is absent', () => {
    const withoutStaff: BookingEmailParams = {
      businessName: baseParams.businessName,
      serviceName: baseParams.serviceName,
      date: baseParams.date,
      time: baseParams.time,
    };
    const rendered = render('booking_confirmed', Locale.az, withoutStaff);
    expect(rendered.html).not.toContain('Aysel');
  });

  it('uses locale-specific subject copy', () => {
    expect(
      render('booking_confirmed', Locale.az, baseParams).subject,
    ).toContain('təsdiqləndi');
    expect(
      render('booking_confirmed', Locale.ru, baseParams).subject,
    ).toContain('подтверждена');
    expect(
      render('booking_confirmed', Locale.en, baseParams).subject,
    ).toContain('confirmed');
  });
});

describe('booking_reminder template', () => {
  it('renders for all three locales', () => {
    for (const locale of LOCALES) {
      const rendered = render('booking_reminder', locale, baseParams);
      expect(rendered.html).toContain('Test Salon');
      expect(rendered.html).toContain('14:30');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('is distinct from booking_confirmed copy', () => {
    const confirmed = render('booking_confirmed', Locale.en, baseParams);
    const reminder = render('booking_reminder', Locale.en, baseParams);
    expect(reminder.html).not.toBe(confirmed.html);
    expect(reminder.subject).toContain('Reminder');
  });
});

describe('booking_cancelled_customer template', () => {
  it('renders for all three locales', () => {
    for (const locale of LOCALES) {
      const rendered = render('booking_cancelled_customer', locale, baseParams);
      expect(rendered.html).toContain('Test Salon');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('uses locale-specific subject copy', () => {
    expect(
      render('booking_cancelled_customer', Locale.az, baseParams).subject,
    ).toContain('ləğv edildi');
    expect(
      render('booking_cancelled_customer', Locale.ru, baseParams).subject,
    ).toContain('отменена');
    expect(
      render('booking_cancelled_customer', Locale.en, baseParams).subject,
    ).toContain('cancelled');
  });
});

describe('booking_request_owner template', () => {
  it('renders for all three locales with the customer name', () => {
    for (const locale of LOCALES) {
      const rendered = render('booking_request_owner', locale, ownerParams);
      expect(rendered.html).toContain('Elvin Məmmədov');
      expect(rendered.html).toContain('Saç kəsimi');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });
});

describe('booking_cancelled_business template', () => {
  it('renders for all three locales with the customer name', () => {
    for (const locale of LOCALES) {
      const rendered = render(
        'booking_cancelled_business',
        locale,
        ownerParams,
      );
      expect(rendered.html).toContain('Elvin Məmmədov');
      expect(rendered.html).toContain(BRAND_NAME);
    }
  });

  it('is distinct from booking_request_owner copy', () => {
    const request = render('booking_request_owner', Locale.en, ownerParams);
    const cancelled = render(
      'booking_cancelled_business',
      Locale.en,
      ownerParams,
    );
    expect(cancelled.html).not.toBe(request.html);
  });
});
