import { describe, expect, it } from "vitest";

import { assignLanes } from "./layout";
import type { CalendarBooking } from "./types";

function booking(id: string, startsAtIso: string, endsAtIso: string): CalendarBooking {
  return {
    id,
    serviceId: "svc",
    staffId: null,
    startsAtIso,
    endsAtIso,
    status: "CONFIRMED",
    priceAzn: 20,
    serviceNameAz: "Xidmət",
    staffName: null,
    customerName: "Müştəri",
    customerPhone: null,
    walkInName: null,
    walkInPhone: null,
  };
}

describe("assignLanes", () => {
  it("gives non-overlapping bookings a single lane each", () => {
    const a = booking("a", "2026-07-21T05:00:00Z", "2026-07-21T05:30:00Z");
    const b = booking("b", "2026-07-21T05:30:00Z", "2026-07-21T06:00:00Z");

    const result = assignLanes([a, b]);
    expect(result).toEqual([
      { booking: a, laneIndex: 0, laneCount: 1 },
      { booking: b, laneIndex: 0, laneCount: 1 },
    ]);
  });

  it("splits two overlapping bookings into separate lanes", () => {
    const a = booking("a", "2026-07-21T05:00:00Z", "2026-07-21T06:00:00Z");
    const b = booking("b", "2026-07-21T05:30:00Z", "2026-07-21T06:30:00Z");

    const result = assignLanes([a, b]);
    const byId = Object.fromEntries(result.map((r) => [r.booking.id, r]));
    expect(byId.a.laneIndex).not.toBe(byId.b.laneIndex);
    expect(byId.a.laneCount).toBe(2);
    expect(byId.b.laneCount).toBe(2);
  });

  it("a booking that doesn't overlap anything keeps laneCount 1 even if others in the group overlap", () => {
    const a = booking("a", "2026-07-21T05:00:00Z", "2026-07-21T06:00:00Z");
    const b = booking("b", "2026-07-21T05:30:00Z", "2026-07-21T06:30:00Z");
    const c = booking("c", "2026-07-21T09:00:00Z", "2026-07-21T09:30:00Z");

    const result = assignLanes([a, b, c]);
    const byId = Object.fromEntries(result.map((r) => [r.booking.id, r]));
    expect(byId.c.laneCount).toBe(1);
    expect(byId.c.laneIndex).toBe(0);
  });
});
