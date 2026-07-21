import { describe, expect, it } from "vitest";
import {
  bookingCreateSchema,
  finSchema,
  otpCodeSchema,
  phoneAzSchema,
  registerCompleteSchema,
  voenSchema,
  workingHoursSchema,
} from "../src/validation";
import { pickLocalized, type LocalizedText } from "../src/i18n";

describe("phoneAzSchema", () => {
  it("accepts a valid Azerbaijani phone number", () => {
    expect(phoneAzSchema.safeParse("+994501234567").success).toBe(true);
  });

  it("rejects a phone number with too few digits", () => {
    expect(phoneAzSchema.safeParse("+99450123456").success).toBe(false);
  });

  it("rejects a phone number missing the +994 prefix", () => {
    expect(phoneAzSchema.safeParse("994501234567").success).toBe(false);
  });

  it("rejects a phone number with too many digits", () => {
    expect(phoneAzSchema.safeParse("+9945012345678").success).toBe(false);
  });
});

describe("voenSchema", () => {
  it("accepts exactly 10 digits", () => {
    expect(voenSchema.safeParse("1234567890").success).toBe(true);
  });

  it("rejects fewer than 10 digits", () => {
    expect(voenSchema.safeParse("123456789").success).toBe(false);
  });

  it("rejects non-digit characters", () => {
    expect(voenSchema.safeParse("123456789A").success).toBe(false);
  });
});

describe("finSchema", () => {
  it("accepts exactly 7 uppercase alphanumeric characters", () => {
    expect(finSchema.safeParse("AB1234C").success).toBe(true);
  });

  it("rejects lowercase characters", () => {
    expect(finSchema.safeParse("ab1234c").success).toBe(false);
  });

  it("rejects fewer than 7 characters", () => {
    expect(finSchema.safeParse("AB123C").success).toBe(false);
  });

  it("rejects more than 7 characters", () => {
    expect(finSchema.safeParse("AB1234CD").success).toBe(false);
  });
});

describe("otpCodeSchema", () => {
  it("accepts exactly 6 digits", () => {
    expect(otpCodeSchema.safeParse("123456").success).toBe(true);
  });

  it("rejects 5 digits", () => {
    expect(otpCodeSchema.safeParse("12345").success).toBe(false);
  });

  it("rejects non-numeric codes", () => {
    expect(otpCodeSchema.safeParse("12345a").success).toBe(false);
  });
});

describe("workingHoursSchema", () => {
  const base = { weekday: 1, startMin: 540, endMin: 1080 };

  it("accepts valid hours with no break", () => {
    expect(workingHoursSchema.safeParse(base).success).toBe(true);
  });

  it("accepts valid hours with a break inside the range", () => {
    expect(
      workingHoursSchema.safeParse({ ...base, breakStartMin: 720, breakEndMin: 780 }).success,
    ).toBe(true);
  });

  it("rejects when startMin is not before endMin", () => {
    expect(workingHoursSchema.safeParse({ ...base, startMin: 1080, endMin: 540 }).success).toBe(
      false,
    );
  });

  it("rejects when break starts before the working start", () => {
    expect(
      workingHoursSchema.safeParse({ ...base, breakStartMin: 500, breakEndMin: 600 }).success,
    ).toBe(false);
  });

  it("rejects when break ends after the working end", () => {
    expect(
      workingHoursSchema.safeParse({ ...base, breakStartMin: 1000, breakEndMin: 1100 }).success,
    ).toBe(false);
  });

  it("rejects when only breakStartMin is provided", () => {
    expect(workingHoursSchema.safeParse({ ...base, breakStartMin: 720 }).success).toBe(false);
  });

  it("rejects when weekday is out of range", () => {
    expect(workingHoursSchema.safeParse({ ...base, weekday: 7 }).success).toBe(false);
  });
});

describe("bookingCreateSchema", () => {
  it("accepts a minimal valid booking", () => {
    expect(
      bookingCreateSchema.safeParse({
        businessSlug: "some-business",
        serviceId: "svc_1",
        startsAtIso: "2026-08-01T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rejects an invalid fin when provided", () => {
    expect(
      bookingCreateSchema.safeParse({
        businessSlug: "some-business",
        serviceId: "svc_1",
        startsAtIso: "2026-08-01T10:00:00.000Z",
        fin: "invalid",
      }).success,
    ).toBe(false);
  });
});

describe("registerCompleteSchema dateOfBirth format", () => {
  const basePayload = {
    email: "customer@example.com",
    code: "123456",
    password: "password123",
    fullName: "Test User",
    phone: "+994501234567",
    preferredLanguage: "az" as const,
  };

  it("accepts a plain ISO date (YYYY-MM-DD)", () => {
    expect(
      registerCompleteSchema.safeParse({ ...basePayload, dateOfBirth: "1990-01-01" }).success,
    ).toBe(true);
  });

  it("rejects a full ISO datetime (regression: must stay z.string().date(), not .datetime())", () => {
    expect(
      registerCompleteSchema.safeParse({
        ...basePayload,
        dateOfBirth: "1990-01-01T00:00:00Z",
      }).success,
    ).toBe(false);
  });

  it("accepts a payload with dateOfBirth omitted (optional)", () => {
    expect(registerCompleteSchema.safeParse(basePayload).success).toBe(true);
  });
});

describe("pickLocalized", () => {
  it("returns the requested locale's text when present", () => {
    const t: LocalizedText = { az: "Salam", ru: "Привет", en: "Hello" };
    expect(pickLocalized(t, "en")).toBe("Hello");
  });

  it("falls back to az when ru is requested but only az is present", () => {
    const t: LocalizedText = { az: "Salam" };
    expect(pickLocalized(t, "ru")).toBe("Salam");
  });

  it("falls back to az (spec order az->ru->en) when en is requested but only ru+az are present", () => {
    const t: LocalizedText = { az: "Salam", ru: "Привет" };
    expect(pickLocalized(t, "en")).toBe("Salam");
  });

  it("falls back to ru when en is requested, en/az are empty, and ru is present", () => {
    const t: LocalizedText = { az: "", ru: "Привет" };
    expect(pickLocalized(t, "en")).toBe("Привет");
  });

  it("always returns a string (az mandatory) when nothing else is available", () => {
    const t: LocalizedText = { az: "Salam" };
    expect(pickLocalized(t, "en")).toBe("Salam");
  });
});
