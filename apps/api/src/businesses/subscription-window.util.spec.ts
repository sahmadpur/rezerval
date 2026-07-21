import { computeSubscriptionWindow } from './subscription-window.util';

describe('computeSubscriptionWindow', () => {
  it('computes trialEndsAt as +3 calendar months and billingAnchorDay as the Baku day-of-month, for a mid-afternoon Baku instant', () => {
    // 2026-01-17T10:00:00Z = 2026-01-17T14:00:00+04:00 (Asia/Baku, no DST)
    const now = new Date('2026-01-17T10:00:00.000Z');
    const result = computeSubscriptionWindow(now);

    expect(result.billingAnchorDay).toBe(17);
    // +3 calendar months, same Baku wall-clock time -> 2026-04-17T14:00 Baku = 2026-04-17T10:00Z
    expect(result.trialEndsAt.toISOString()).toBe('2026-04-17T10:00:00.000Z');
    // +1 calendar month
    expect(result.currentPeriodEnd.toISOString()).toBe(
      '2026-02-17T10:00:00.000Z',
    );
  });

  it('uses the Asia/Baku calendar date, not the UTC calendar date, when they differ near midnight', () => {
    // 2026-01-17T21:00:00Z = 2026-01-18T01:00:00+04:00 (Asia/Baku) -> Baku day is 18, not 17.
    const now = new Date('2026-01-17T21:00:00.000Z');
    const result = computeSubscriptionWindow(now);

    expect(result.billingAnchorDay).toBe(18);
    expect(result.trialEndsAt.toISOString()).toBe('2026-04-17T21:00:00.000Z');
  });

  it('clamps to the last day of a shorter month (Jan 31 + 1 month -> Feb 28)', () => {
    // 2026-01-31T06:00:00Z = 2026-01-31T10:00:00+04:00 (Asia/Baku)
    const now = new Date('2026-01-31T06:00:00.000Z');
    const result = computeSubscriptionWindow(now);

    expect(result.billingAnchorDay).toBe(31);
    // Feb 2026 has 28 days -> currentPeriodEnd clamps to Feb 28, 10:00 Baku = 06:00Z
    expect(result.currentPeriodEnd.toISOString()).toBe(
      '2026-02-28T06:00:00.000Z',
    );
  });

  it('clamps trialEndsAt to the last day of a shorter month (Jan 31 + 3 months -> Apr 30)', () => {
    // 2026-01-31T06:00:00Z = 2026-01-31T10:00:00+04:00 (Asia/Baku)
    const now = new Date('2026-01-31T06:00:00.000Z');
    const result = computeSubscriptionWindow(now);

    // April 2026 has 30 days -> trialEndsAt clamps to Apr 30, 10:00 Baku = 06:00Z
    expect(result.trialEndsAt.toISOString()).toBe('2026-04-30T06:00:00.000Z');
  });
});
