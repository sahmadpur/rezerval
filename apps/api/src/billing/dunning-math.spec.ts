import { addHours } from 'date-fns';
import { billingDateForMonth } from './billing-math';
import { ageInBakuDays } from './dunning-math';

describe('ageInBakuDays', () => {
  // Baku midnight on 15 July 2026, offset +5h to mimic the 05:00 Asia/Baku
  // cron run -- doesn't cross a Baku calendar-day boundary.
  const issuedAt = addHours(billingDateForMonth(15, 2026, 6), 5);

  it('is 0 on the issuance day itself', () => {
    expect(ageInBakuDays(issuedAt, issuedAt)).toBe(0);
  });

  it('is 1 the day after issuance, at the same wall-clock hour', () => {
    const dayAfter = addHours(billingDateForMonth(16, 2026, 6), 5);
    expect(ageInBakuDays(issuedAt, dayAfter)).toBe(1);
  });

  it('is 7 exactly a week later', () => {
    const weekLater = addHours(billingDateForMonth(22, 2026, 6), 5);
    expect(ageInBakuDays(issuedAt, weekLater)).toBe(7);
  });

  it('counts a new Baku calendar day even if fewer than 24 wall-clock hours have passed', () => {
    // Issued at 23:00 Baku on the 15th; checked at 01:00 Baku on the 16th --
    // only 2 hours later, but a new Baku calendar day.
    const issuedLateNight = addHours(billingDateForMonth(15, 2026, 6), 23);
    const checkedEarlyMorning = addHours(billingDateForMonth(16, 2026, 6), 1);
    expect(ageInBakuDays(issuedLateNight, checkedEarlyMorning)).toBe(1);
  });

  it('does not count a day that has not yet turned over in Baku', () => {
    // Issued at 00:30 Baku on the 15th; checked at 23:00 Baku the same day.
    const issuedEarly = addHours(billingDateForMonth(15, 2026, 6), 0.5);
    const laterSameDay = addHours(billingDateForMonth(15, 2026, 6), 23);
    expect(ageInBakuDays(issuedEarly, laterSameDay)).toBe(0);
  });

  it('is independent of the process timezone', () => {
    const dayAfter = addHours(billingDateForMonth(16, 2026, 6), 5);
    const originalTz = process.env.TZ;
    try {
      process.env.TZ = 'America/New_York';
      expect(ageInBakuDays(issuedAt, dayAfter)).toBe(1);
    } finally {
      process.env.TZ = originalTz;
    }
  });
});
