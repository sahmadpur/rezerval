import { describe, expect, it } from "vitest";

import { adaptBooking, adaptBookings } from "./adapter";

const rawMinimal = {
  id: "bkg_1",
  businessId: "biz_1",
  serviceId: "svc_1",
  staffId: "staff_1",
  startsAtIso: "2026-08-01T10:00:00.000Z",
  endsAtIso: "2026-08-01T10:30:00.000Z",
  status: "CONFIRMED",
  priceAzn: 25,
  createdAtIso: "2026-07-01T00:00:00.000Z",
};

describe("adaptBooking", () => {
  it("maps today's actual GET /bookings/mine shape, defaulting unavailable fields to null", () => {
    expect(adaptBooking(rawMinimal)).toEqual({
      id: "bkg_1",
      businessId: "biz_1",
      businessName: null,
      businessSlug: null,
      serviceId: "svc_1",
      serviceName: null,
      staffId: "staff_1",
      staffName: null,
      startsAtIso: "2026-08-01T10:00:00.000Z",
      endsAtIso: "2026-08-01T10:30:00.000Z",
      status: "CONFIRMED",
      priceAzn: 25,
      cancellationPolicyHours: null,
    });
  });

  it("reads richer fields when present, future-proofing against an API upgrade", () => {
    const result = adaptBooking({
      ...rawMinimal,
      businessName: "Barber Studio",
      slug: "barber-studio",
      serviceName: "Haircut",
      staffName: "Vüqar",
      cancellationPolicyHours: 4,
    });
    expect(result.businessName).toBe("Barber Studio");
    expect(result.businessSlug).toBe("barber-studio");
    expect(result.serviceName).toBe("Haircut");
    expect(result.staffName).toBe("Vüqar");
    expect(result.cancellationPolicyHours).toBe(4);
  });

  it("prefers businessSlug over slug and businessName over publicName when both are present", () => {
    const result = adaptBooking({
      ...rawMinimal,
      businessName: "Preferred",
      publicName: "Fallback",
      businessSlug: "preferred-slug",
      slug: "fallback-slug",
    });
    expect(result.businessName).toBe("Preferred");
    expect(result.businessSlug).toBe("preferred-slug");
  });
});

describe("adaptBookings", () => {
  it("maps an array and ignores non-array input", () => {
    expect(adaptBookings([rawMinimal])).toHaveLength(1);
    expect(adaptBookings(null)).toEqual([]);
    expect(adaptBookings(undefined)).toEqual([]);
  });
});
