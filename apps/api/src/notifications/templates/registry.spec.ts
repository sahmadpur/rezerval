import { Locale } from '@prisma/client';
import { render, templates } from './registry';

/**
 * Permanent guard for the notification template registry: every entry
 * registered in `templates` must render a non-empty subject and body for
 * all three supported locales (az/ru/en).
 *
 * Each individual template already has its own spec (see
 * `booking-templates.spec.ts`, `dunning-templates.spec.ts`,
 * `invoice-issued.spec.ts`) asserting locale-specific copy, and the
 * `LocalizedTemplate<P> = Record<Locale, ...>` type already forces every
 * registry entry to declare all three locales at compile time. This test
 * is the *runtime* backstop for both: it iterates the registry itself (so
 * a newly added template type is covered automatically, with no per-entry
 * spec required) and catches accidental empty-string renders that would
 * still type-check.
 *
 * A generous superset of every template's param fields is used so any
 * registered template can render without a "cannot read property of
 * undefined" crash, regardless of which fields it actually needs.
 */
const ALL_LOCALES = [Locale.az, Locale.ru, Locale.en];

const supersetParams = {
  // otp-code
  code: '123456',
  purpose: 'REGISTER',
  // invoice-issued / payment-warning / account-locked / account-reactivated
  invoiceNumber: 'INV-2026-000042',
  periodStart: '17.07.2026',
  periodEnd: '17.08.2026',
  plan: 'STANDARD',
  amount: '30.00 AZN',
  status: 'UNPAID',
  dueDate: '24.07.2026',
  daysRemaining: 3,
  day: 1,
  // booking-*
  businessName: 'Test Salon',
  serviceName: 'Saç kəsimi',
  date: '22.07.2026',
  time: '14:30',
  staffName: 'Aysel',
  customerName: 'Elvin Məmmədov',
};

describe('notification template registry completeness', () => {
  const templateNames = Object.keys(templates);

  it('has at least the known set of registered template types', () => {
    // Sanity check that this test is actually exercising something -- an
    // empty registry would otherwise make every `it.each` below vacuously
    // pass.
    expect(templateNames.length).toBeGreaterThan(0);
  });

  it.each(templateNames)(
    '"%s" renders a non-empty subject and html for az, ru, and en',
    (templateName) => {
      for (const locale of ALL_LOCALES) {
        const rendered = render(templateName, locale, supersetParams);
        expect(rendered.subject).toEqual(expect.any(String));
        expect(rendered.subject.trim().length).toBeGreaterThan(0);
        expect(rendered.html).toEqual(expect.any(String));
        expect(rendered.html.trim().length).toBeGreaterThan(0);
      }
    },
  );

  it('throws a clear error for an unregistered template type', () => {
    expect(() => render('not_a_real_template', Locale.az, {})).toThrow(
      /Unknown notification template type/,
    );
  });
});
