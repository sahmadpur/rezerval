import { describe, expect, it } from "vitest";

import { cancellationCutoff, isWithinCancellationWindow } from "./policy";

describe("cancellationCutoff", () => {
  it("subtracts the policy hours from the start time", () => {
    expect(cancellationCutoff("2026-08-01T10:00:00.000Z", 2)).toEqual(
      new Date("2026-08-01T08:00:00.000Z"),
    );
  });
});

describe("isWithinCancellationWindow", () => {
  it("is true when now is well before the cutoff", () => {
    const now = new Date("2026-08-01T04:00:00.000Z");
    expect(isWithinCancellationWindow("2026-08-01T10:00:00.000Z", 2, now)).toBe(true);
  });

  it("is false once now has reached the cutoff", () => {
    const now = new Date("2026-08-01T08:00:00.000Z");
    expect(isWithinCancellationWindow("2026-08-01T10:00:00.000Z", 2, now)).toBe(false);
  });

  it("is false past the cutoff", () => {
    const now = new Date("2026-08-01T09:00:00.000Z");
    expect(isWithinCancellationWindow("2026-08-01T10:00:00.000Z", 2, now)).toBe(false);
  });

  it("is true (never gates client-side) when the policy is unknown", () => {
    const now = new Date("2026-08-01T09:59:00.000Z");
    expect(isWithinCancellationWindow("2026-08-01T10:00:00.000Z", null, now)).toBe(true);
  });
});
