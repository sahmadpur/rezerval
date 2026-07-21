import fc from 'fast-check';
import { fromZonedTime } from 'date-fns-tz';
import {
  computeSlots,
  pickLeastLoaded,
  type SlotQuery,
  type WorkingHoursRow,
} from './slot-engine';

/**
 * Test date is a Tuesday in Asia/Baku: 2026-07-21 -> weekday index 1 (0=Monday).
 */
const DATE = '2026-07-21';
const WEEKDAY = 1;

/** Build a UTC Date for `minutesFromMidnight` on DATE, Asia/Baku wall-clock time. */
function bakuTime(minutesFromMidnight: number): Date {
  const hours = Math.floor(minutesFromMidnight / 60);
  const minutes = minutesFromMidnight % 60;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return fromZonedTime(`${DATE}T${hh}:${mm}:00`, 'Asia/Baku');
}

function hoursRow(overrides: Partial<WorkingHoursRow> = {}): WorkingHoursRow {
  return {
    weekday: WEEKDAY,
    startMin: 9 * 60,
    endMin: 18 * 60,
    breakStartMin: null,
    breakEndMin: null,
    ...overrides,
  };
}

function baseQuery(overrides: Partial<SlotQuery> = {}): SlotQuery {
  return {
    date: DATE,
    service: { durationMin: 15, bufferMin: 0 },
    staffCandidates: [{ staffId: null, hours: [hoursRow()] }],
    existingBookings: [],
    now: bakuTime(0),
    ...overrides,
  };
}

describe('computeSlots - grid alignment', () => {
  it('anchors the 15-minute grid to the interval start, not clock quarter-hours', () => {
    // interval 09:10-10:00 -> grid should be 09:10, 09:25, 09:40 (09:55+15=10:10 overflows)
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [hoursRow({ startMin: 9 * 60 + 10, endMin: 10 * 60 })],
        },
      ],
    });
    const slots = computeSlots(q);
    expect(slots.map((s) => s.startsAt.getTime())).toEqual([
      bakuTime(9 * 60 + 10).getTime(),
      bakuTime(9 * 60 + 25).getTime(),
      bakuTime(9 * 60 + 40).getTime(),
    ]);
  });

  it('generates slots every 15 minutes across a full open interval', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
      ],
    });
    const slots = computeSlots(q);
    expect(slots.map((s) => s.startsAt.getTime())).toEqual(
      [0, 15, 30, 45].map((m) => bakuTime(9 * 60 + m).getTime()),
    );
  });
});

describe('computeSlots - end fit before closing', () => {
  it('only includes candidates whose end (duration+buffer) fits within the interval, boundary inclusive', () => {
    const q = baseQuery({
      service: { durationMin: 30, bufferMin: 15 }, // total 45 min
      staffCandidates: [
        {
          staffId: null,
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
      ],
    });
    const slots = computeSlots(q);
    // 9:00+45=9:45 fits; 9:15+45=10:00 fits exactly (boundary inclusive); 9:30+45=10:15 doesn't fit
    expect(slots.map((s) => s.startsAt.getTime())).toEqual([
      bakuTime(9 * 60).getTime(),
      bakuTime(9 * 60 + 15).getTime(),
    ]);
    expect(slots[1].endsAt.getTime()).toEqual(bakuTime(10 * 60).getTime());
  });
});

describe('computeSlots - breaks', () => {
  it('excludes candidates during a break, splitting the day into separate intervals', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [
            hoursRow({
              startMin: 9 * 60,
              endMin: 12 * 60,
              breakStartMin: 10 * 60,
              breakEndMin: 11 * 60,
            }),
          ],
        },
      ],
    });
    const slots = computeSlots(q);
    const starts = slots.map((s) => s.startsAt.getTime());
    // morning interval [9:00,10:00): 9:00,9:15,9:30,9:45
    // afternoon interval [11:00,12:00): 11:00,11:15,11:30,11:45
    expect(starts).toEqual(
      [0, 15, 30, 45]
        .map((m) => bakuTime(9 * 60 + m).getTime())
        .concat([0, 15, 30, 45].map((m) => bakuTime(11 * 60 + m).getTime())),
    );
    // nothing between 10:00 and 11:00
    for (const s of slots) {
      const h = s.startsAt.getTime();
      expect(
        h >= bakuTime(10 * 60).getTime() && h < bakuTime(11 * 60).getTime(),
      ).toBe(false);
    }
  });

  it('returns [] when the break spans the entire working interval', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [
            hoursRow({
              startMin: 9 * 60,
              endMin: 10 * 60,
              breakStartMin: 9 * 60,
              breakEndMin: 10 * 60,
            }),
          ],
        },
      ],
    });
    expect(computeSlots(q)).toEqual([]);
  });

  it('produces no spurious zero-length interval when the break starts exactly at open', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [
            hoursRow({
              startMin: 9 * 60,
              endMin: 10 * 60,
              breakStartMin: 9 * 60, // break starts exactly at open
              breakEndMin: 9 * 60 + 30,
            }),
          ],
        },
      ],
    });
    const slots = computeSlots(q);
    const starts = slots.map((s) => s.startsAt.getTime());
    // only the post-break portion [9:30,10:00) should produce slots
    expect(starts).toEqual([30, 45].map((m) => bakuTime(9 * 60 + m).getTime()));
  });

  it('produces no spurious zero-length interval when the break ends exactly at close', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [
            hoursRow({
              startMin: 9 * 60,
              endMin: 10 * 60,
              breakStartMin: 9 * 60 + 30,
              breakEndMin: 10 * 60, // break ends exactly at close
            }),
          ],
        },
      ],
    });
    const slots = computeSlots(q);
    const starts = slots.map((s) => s.startsAt.getTime());
    // only the pre-break portion [9:00,9:30) should produce slots
    expect(starts).toEqual([0, 15].map((m) => bakuTime(9 * 60 + m).getTime()));
  });

  it('returns [] when durationMin + bufferMin is longer than the working interval', () => {
    const q = baseQuery({
      service: { durationMin: 45, bufferMin: 20 }, // total 65 min > 60-min interval
      staffCandidates: [
        {
          staffId: null,
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
      ],
    });
    expect(computeSlots(q)).toEqual([]);
  });
});

describe('computeSlots - overlap with existing bookings', () => {
  it('blocks only candidates overlapping an existing booking for the same staff', () => {
    const staffId = 'staff-1';
    const q = baseQuery({
      staffCandidates: [
        { staffId, hours: [hoursRow({ startMin: 9 * 60, endMin: 12 * 60 })] },
      ],
      existingBookings: [
        { staffId, startsAt: bakuTime(9 * 60 + 30), endsAt: bakuTime(10 * 60) },
      ],
    });
    const slots = computeSlots(q);
    const starts = slots.map((s) => s.startsAt.getTime());
    // 9:15-9:30 doesn't overlap [9:30,10:00) -> allowed
    expect(starts).toContain(bakuTime(9 * 60 + 15).getTime());
    // 9:30 and 9:45 overlap the booking -> blocked
    expect(starts).not.toContain(bakuTime(9 * 60 + 30).getTime());
    expect(starts).not.toContain(bakuTime(9 * 60 + 45).getTime());
    // 10:00 starts exactly when booking ends -> allowed (no overlap)
    expect(starts).toContain(bakuTime(10 * 60).getTime());
  });

  it('does not block a different staff member for the same time range', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: 'staff-1',
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
      ],
      existingBookings: [
        {
          staffId: 'staff-2',
          startsAt: bakuTime(9 * 60),
          endsAt: bakuTime(9 * 60 + 30),
        },
      ],
    });
    const slots = computeSlots(q);
    expect(slots.map((s) => s.startsAt.getTime())).toContain(
      bakuTime(9 * 60).getTime(),
    );
  });
});

describe('computeSlots - past exclusion', () => {
  it('drops candidates at or before `now`', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: null,
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
      ],
      now: bakuTime(9 * 60 + 15), // exactly equal to a candidate start
    });
    const slots = computeSlots(q);
    const starts = slots.map((s) => s.startsAt.getTime());
    expect(starts).not.toContain(bakuTime(9 * 60).getTime());
    expect(starts).not.toContain(bakuTime(9 * 60 + 15).getTime()); // <= now dropped
    expect(starts).toContain(bakuTime(9 * 60 + 30).getTime());
    expect(starts).toContain(bakuTime(9 * 60 + 45).getTime());
  });
});

describe('computeSlots - per-candidate hours (staff override beats business hours)', () => {
  it('respects each staffCandidate own hours independently', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: 'staff-A',
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
        {
          staffId: 'staff-B',
          hours: [hoursRow({ startMin: 13 * 60, endMin: 14 * 60 })],
        },
      ],
    });
    const slots = computeSlots(q);
    const aSlots = slots.filter((s) => s.staffId === 'staff-A');
    const bSlots = slots.filter((s) => s.staffId === 'staff-B');
    expect(
      aSlots.every((s) => s.startsAt.getTime() < bakuTime(10 * 60).getTime()),
    ).toBe(true);
    expect(
      bSlots.every((s) => s.startsAt.getTime() >= bakuTime(13 * 60).getTime()),
    ).toBe(true);
    expect(aSlots.length).toBeGreaterThan(0);
    expect(bSlots.length).toBeGreaterThan(0);
  });
});

describe('computeSlots - any staff union/dedupe/least-loaded', () => {
  it('unions candidates across staff, dedupes by startsAt, keeping the least-loaded staff', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: 'staff-A',
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
        {
          staffId: 'staff-B',
          hours: [hoursRow({ startMin: 9 * 60, endMin: 10 * 60 })],
        },
      ],
      existingBookings: [
        // staff-B has 2 existing bookings that day, staff-A has 0 -> staff-A wins ties everywhere
        {
          staffId: 'staff-B',
          startsAt: bakuTime(11 * 60),
          endsAt: bakuTime(11 * 60 + 15),
        },
        {
          staffId: 'staff-B',
          startsAt: bakuTime(12 * 60),
          endsAt: bakuTime(12 * 60 + 15),
        },
      ],
    });
    const slots = computeSlots(q);
    const starts = slots.map((s) => s.startsAt.getTime());
    // no duplicate startsAt timestamps
    expect(new Set(starts).size).toEqual(starts.length);
    expect(slots.every((s) => s.staffId === 'staff-A')).toBe(true);
  });

  it('breaks ties lexicographically ascending by staffId', () => {
    const q = baseQuery({
      staffCandidates: [
        {
          staffId: 'zzz',
          hours: [hoursRow({ startMin: 9 * 60, endMin: 9 * 60 + 15 })],
        },
        {
          staffId: 'aaa',
          hours: [hoursRow({ startMin: 9 * 60, endMin: 9 * 60 + 15 })],
        },
      ],
      existingBookings: [],
    });
    const slots = computeSlots(q);
    expect(slots).toHaveLength(1);
    expect(slots[0].staffId).toEqual('aaa');
  });
});

describe('computeSlots - empty hours', () => {
  it('returns [] when no staffCandidate has hours for the weekday', () => {
    const q = baseQuery({
      staffCandidates: [
        { staffId: null, hours: [] },
        {
          staffId: 'staff-1',
          hours: [hoursRow({ weekday: (WEEKDAY + 1) % 7 })],
        },
      ],
    });
    expect(computeSlots(q)).toEqual([]);
  });
});

describe('pickLeastLoaded', () => {
  it('returns the staffId with fewest existing bookings', () => {
    const result = pickLeastLoaded(
      ['a', 'b', 'c'],
      [{ staffId: 'a' }, { staffId: 'a' }, { staffId: 'b' }],
    );
    expect(result).toEqual('c');
  });

  it('breaks ties lexicographically ascending', () => {
    const result = pickLeastLoaded(['b', 'a'], []);
    expect(result).toEqual('a');
  });

  it('ignores existing bookings for staff not in the candidate list', () => {
    const result = pickLeastLoaded(
      ['a', 'b'],
      [{ staffId: 'z' }, { staffId: 'z' }, { staffId: 'b' }],
    );
    expect(result).toEqual('a');
  });

  it('throws a clear error when staffIds is empty', () => {
    expect(() => pickLeastLoaded([], [])).toThrow(
      'pickLeastLoaded: staffIds must not be empty',
    );
  });
});

describe('computeSlots - property: no returned slot overlaps an existing booking of the same staff', () => {
  it('holds for randomized hours, bookings, and staff', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1439 }), // pointA (day is capped at 1440 min)
        fc.integer({ min: 0, max: 1439 }), // pointB
        fc.integer({ min: 5, max: 60 }), // durationMin
        fc.integer({ min: 0, max: 30 }), // bufferMin
        fc.array(
          fc.record({
            offset: fc.integer({ min: 0, max: 1440 }),
            length: fc.integer({ min: 5, max: 120 }),
          }),
          { minLength: 1, maxLength: 5 },
        ),
        (pointA, pointB, durationMin, bufferMin, bookingDefs) => {
          const startMin = Math.min(pointA, pointB);
          const rawEndMin = Math.max(pointA, pointB);
          // ensure endMin > startMin, capped at 1440 (a full day)
          const endMin = rawEndMin > startMin ? rawEndMin : startMin + 1;
          const staffId = 'staff-prop';
          const existingBookings = bookingDefs.map((b) => ({
            staffId,
            startsAt: bakuTime(b.offset),
            endsAt: bakuTime(b.offset + b.length),
          }));
          const q: SlotQuery = {
            date: DATE,
            service: { durationMin, bufferMin },
            staffCandidates: [
              { staffId, hours: [hoursRow({ startMin, endMin })] },
            ],
            existingBookings,
            now: bakuTime(0),
          };
          const slots = computeSlots(q);
          for (const slot of slots) {
            for (const booking of existingBookings) {
              const overlaps =
                slot.startsAt.getTime() < booking.endsAt.getTime() &&
                booking.startsAt.getTime() < slot.endsAt.getTime();
              expect(overlaps).toBe(false);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
