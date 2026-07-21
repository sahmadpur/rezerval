import {
  bakuDateOf,
  billingDateForMonth,
  invoiceAmount,
  isBillingDay,
  nextInvoiceNumber,
  trialMonthNumber,
} from './billing-math';

describe('billingDateForMonth', () => {
  it('anchors on the 17th for a normal (31-day) month: January', () => {
    const date = billingDateForMonth(17, 2026, 0); // January
    // 2026-01-17T00:00 Asia/Baku (UTC+4, no DST) = 2026-01-16T20:00:00Z
    expect(date.toISOString()).toBe('2026-01-16T20:00:00.000Z');
    expect(bakuDateOf(date)).toEqual({ y: 2026, m: 1, d: 17 });
  });

  it('anchors on the 17th for every calendar month (no clamping needed)', () => {
    for (let monthIdx0 = 0; monthIdx0 < 12; monthIdx0++) {
      const date = billingDateForMonth(17, 2026, monthIdx0);
      expect(bakuDateOf(date)).toEqual({ y: 2026, m: monthIdx0 + 1, d: 17 });
    }
  });

  it('clamps anchor 31 to April 30 (30-day month)', () => {
    const date = billingDateForMonth(31, 2026, 3); // April
    expect(bakuDateOf(date)).toEqual({ y: 2026, m: 4, d: 30 });
  });

  it('clamps anchor 31 to February 28 in a non-leap year', () => {
    const date = billingDateForMonth(31, 2026, 1); // February, 2026 not leap
    expect(bakuDateOf(date)).toEqual({ y: 2026, m: 2, d: 28 });
  });

  it('clamps anchor 31 to February 29 in a leap year (2028)', () => {
    const date = billingDateForMonth(31, 2028, 1); // February, 2028 leap
    expect(bakuDateOf(date)).toEqual({ y: 2028, m: 2, d: 29 });
  });

  it('clamps anchor 30 to February 28 in a non-leap year', () => {
    const date = billingDateForMonth(30, 2026, 1);
    expect(bakuDateOf(date)).toEqual({ y: 2026, m: 2, d: 28 });
  });

  it('clamps anchor 29 to February 28 in a non-leap year', () => {
    const date = billingDateForMonth(29, 2026, 1);
    expect(bakuDateOf(date)).toEqual({ y: 2026, m: 2, d: 28 });
  });

  it('clamps anchor 29 to February 29 in a leap year', () => {
    const date = billingDateForMonth(29, 2028, 1);
    expect(bakuDateOf(date)).toEqual({ y: 2028, m: 2, d: 29 });
  });

  it('does not clamp anchor 31 in a real 31-day month (December)', () => {
    const date = billingDateForMonth(31, 2026, 11);
    expect(bakuDateOf(date)).toEqual({ y: 2026, m: 12, d: 31 });
  });

  it('returns Asia/Baku midnight as a UTC Date (round-trips exactly)', () => {
    const date = billingDateForMonth(1, 2026, 5); // June 1
    expect(date.getUTCHours()).toBe(20); // previous day 20:00 UTC = Baku midnight
    expect(date.getUTCMinutes()).toBe(0);
  });
});

describe('isBillingDay', () => {
  it('is true when today matches the anchor day exactly', () => {
    expect(isBillingDay(17, { y: 2026, m: 3, d: 17 })).toBe(true);
  });

  it('is false on any other day of the month', () => {
    expect(isBillingDay(17, { y: 2026, m: 3, d: 16 })).toBe(false);
    expect(isBillingDay(17, { y: 2026, m: 3, d: 18 })).toBe(false);
  });

  it('anchor 31 in a 30-day month (April): day 30 is the billing day', () => {
    expect(isBillingDay(31, { y: 2026, m: 4, d: 30 })).toBe(true);
  });

  it('anchor 31 in a 30-day month (April): day 29 is NOT the billing day', () => {
    expect(isBillingDay(31, { y: 2026, m: 4, d: 29 })).toBe(false);
  });

  it('anchor 31 in a real 31-day month bills on day 31', () => {
    expect(isBillingDay(31, { y: 2026, m: 1, d: 31 })).toBe(true);
    expect(isBillingDay(31, { y: 2026, m: 1, d: 30 })).toBe(false);
  });

  it('anchor 31 bills on Feb 28 in a non-leap year', () => {
    expect(isBillingDay(31, { y: 2026, m: 2, d: 28 })).toBe(true);
    expect(isBillingDay(31, { y: 2026, m: 2, d: 27 })).toBe(false);
  });

  it('anchor 31 bills on Feb 29 in a leap year', () => {
    expect(isBillingDay(31, { y: 2028, m: 2, d: 29 })).toBe(true);
    expect(isBillingDay(31, { y: 2028, m: 2, d: 28 })).toBe(false);
  });
});

describe('trialMonthNumber', () => {
  // Registered 2026-01-17: periods starting 01-17, 02-17, 03-17 are trial
  // months 1, 2, 3; trial ends 2026-04-17, so a period starting then (or
  // later) is no longer in trial.
  const registeredAt = billingDateForMonth(17, 2026, 0); // Jan 17
  const trialEndsAt = billingDateForMonth(17, 2026, 3); // Apr 17

  it('is trial month 1 for the registration-anchor period', () => {
    const periodStart = billingDateForMonth(17, 2026, 0); // Jan 17
    expect(trialMonthNumber(trialEndsAt, periodStart, registeredAt)).toBe(1);
  });

  it('is trial month 2 one calendar month later', () => {
    const periodStart = billingDateForMonth(17, 2026, 1); // Feb 17
    expect(trialMonthNumber(trialEndsAt, periodStart, registeredAt)).toBe(2);
  });

  it('is trial month 3 two calendar months later', () => {
    const periodStart = billingDateForMonth(17, 2026, 2); // Mar 17
    expect(trialMonthNumber(trialEndsAt, periodStart, registeredAt)).toBe(3);
  });

  it('is null once the period reaches trialEndsAt', () => {
    const periodStart = billingDateForMonth(17, 2026, 3); // Apr 17 === trialEndsAt
    expect(trialMonthNumber(trialEndsAt, periodStart, registeredAt)).toBeNull();
  });

  it('is null well after trial has ended', () => {
    const periodStart = billingDateForMonth(17, 2026, 6); // Jul 17
    expect(trialMonthNumber(trialEndsAt, periodStart, registeredAt)).toBeNull();
  });
});

describe('invoiceAmount', () => {
  it('is the full plan price with no discount', () => {
    expect(invoiceAmount('STANDARD', 0, false).toFixed(2)).toBe('30.00');
    expect(invoiceAmount('PREMIUM', 0, false).toFixed(2)).toBe('50.00');
  });

  it('applies a 20% discount on PREMIUM -> 40.00', () => {
    expect(invoiceAmount('PREMIUM', 20, false).toFixed(2)).toBe('40.00');
  });

  it('applies a 20% discount on STANDARD -> 24.00', () => {
    expect(invoiceAmount('STANDARD', 20, false).toFixed(2)).toBe('24.00');
  });

  it('is 0.00 during trial regardless of plan', () => {
    expect(invoiceAmount('STANDARD', 0, true).toFixed(2)).toBe('0.00');
    expect(invoiceAmount('PREMIUM', 0, true).toFixed(2)).toBe('0.00');
  });

  it('is 0.00 during trial even with a discount set', () => {
    expect(invoiceAmount('PREMIUM', 50, true).toFixed(2)).toBe('0.00');
  });
});

describe('nextInvoiceNumber', () => {
  it('zero-pads a small sequence number to 6 digits', () => {
    expect(nextInvoiceNumber(2026, 1)).toBe('INV-2026-000001');
  });

  it('does not truncate a 6-digit sequence number', () => {
    expect(nextInvoiceNumber(2026, 123456)).toBe('INV-2026-123456');
  });

  it('uses the given year verbatim', () => {
    expect(nextInvoiceNumber(2025, 42)).toBe('INV-2025-000042');
  });
});
