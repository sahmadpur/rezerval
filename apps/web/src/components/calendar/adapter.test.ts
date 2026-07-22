import { describe, expect, it } from "vitest";

import {
  computeDayBounds,
  DEFAULT_DAY_BOUNDS,
  displayName,
  displayPhone,
  normalizeBooking,
  normalizeBookings,
} from "./adapter";
import type { CalendarBooking } from "./types";

const FULL_ROW = {
  id: "b1",
  businessId: "biz1",
  serviceId: "svc1",
  staffId: "staff1",
  customerId: null,
  walkInName: "Ali Aliyev",
  walkInPhone: "+994501234567",
  startsAtIso: "2026-07-21T09:00:00.000Z",
  endsAtIso: "2026-07-21T09:30:00.000Z",
  status: "PENDING",
  priceAzn: 25,
  createdAtIso: "2026-07-20T09:00:00.000Z",
  serviceNameAz: "Saç kəsimi",
  staffName: "Vali Valiyev",
  customerName: null,
  customerPhone: null,
};

describe("normalizeBooking", () => {
  it("maps every OwnerBookingDto field through", () => {
    expect(normalizeBooking(FULL_ROW)).toEqual({
      id: "b1",
      serviceId: "svc1",
      staffId: "staff1",
      startsAtIso: "2026-07-21T09:00:00.000Z",
      endsAtIso: "2026-07-21T09:30:00.000Z",
      status: "PENDING",
      priceAzn: 25,
      serviceNameAz: "Saç kəsimi",
      staffName: "Vali Valiyev",
      customerName: null,
      customerPhone: null,
      walkInName: "Ali Aliyev",
      walkInPhone: "+994501234567",
    });
  });

  it("returns null when load-bearing fields are missing", () => {
    expect(normalizeBooking({ id: "b1" })).toBeNull();
    expect(normalizeBooking(null)).toBeNull();
    expect(normalizeBooking("not an object")).toBeNull();
  });

  it("returns null for an unrecognized status", () => {
    expect(normalizeBooking({ ...FULL_ROW, status: "BOGUS" })).toBeNull();
  });

  it("defaults missing display/optional fields defensively instead of crashing", () => {
    const minimal = {
      id: "b2",
      startsAtIso: "2026-07-21T09:00:00.000Z",
      endsAtIso: "2026-07-21T09:30:00.000Z",
      status: "CONFIRMED",
    };
    expect(normalizeBooking(minimal)).toEqual({
      id: "b2",
      serviceId: "",
      staffId: null,
      startsAtIso: "2026-07-21T09:00:00.000Z",
      endsAtIso: "2026-07-21T09:30:00.000Z",
      status: "CONFIRMED",
      priceAzn: 0,
      serviceNameAz: "",
      staffName: null,
      customerName: null,
      customerPhone: null,
      walkInName: null,
      walkInPhone: null,
    });
  });
});

describe("normalizeBookings", () => {
  it("drops unparseable rows and keeps the rest", () => {
    const result = normalizeBookings([FULL_ROW, { garbage: true }, null]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("b1");
  });

  it("returns an empty array for a non-array response", () => {
    expect(normalizeBookings({ acceptingBookings: false })).toEqual([]);
  });
});

describe("displayName / displayPhone", () => {
  it("prefers the customer's name/phone over walk-in fields", () => {
    const booking: CalendarBooking = {
      ...(normalizeBooking(FULL_ROW) as CalendarBooking),
      customerName: "Aygün Quliyeva",
      customerPhone: "+994559876543",
    };
    expect(displayName(booking)).toBe("Aygün Quliyeva");
    expect(displayPhone(booking)).toBe("+994559876543");
  });

  it("falls back to walk-in name/phone when there's no customer", () => {
    const booking = normalizeBooking(FULL_ROW) as CalendarBooking;
    expect(displayName(booking)).toBe("Ali Aliyev");
    expect(displayPhone(booking)).toBe("+994501234567");
  });
});

describe("computeDayBounds", () => {
  it("returns the default 08:00-20:00 when there is no working-hours data", () => {
    expect(computeDayBounds(undefined)).toEqual(DEFAULT_DAY_BOUNDS);
    expect(computeDayBounds(null)).toEqual(DEFAULT_DAY_BOUNDS);
    expect(computeDayBounds([])).toEqual(DEFAULT_DAY_BOUNDS);
  });

  it("takes the widest business-level span across weekdays (flat array shape)", () => {
    const raw = [
      { id: "1", staffId: null, weekday: 1, startMin: 540, endMin: 1080 },
      { id: "2", staffId: null, weekday: 2, startMin: 480, endMin: 1020 },
      // Staff override: must not affect the shared grid bounds.
      { id: "3", staffId: "s1", weekday: 1, startMin: 0, endMin: 1439 },
    ];
    expect(computeDayBounds(raw)).toEqual({ startMin: 480, endMin: 1080 });
  });

  it("supports the nested { businessHours, staffOverrides } shape", () => {
    const raw = {
      businessHours: [
        { weekday: 1, startMin: 555, endMin: 1065 }, // 09:15-17:45
      ],
      staffOverrides: [{ staffId: "s1", hours: [{ weekday: 1, startMin: 0, endMin: 1439 }] }],
    };
    // Rounded out to the nearest 15-minute grid boundary.
    expect(computeDayBounds(raw)).toEqual({ startMin: 555, endMin: 1065 });
  });
});
