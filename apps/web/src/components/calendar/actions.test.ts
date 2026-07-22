import { describe, expect, it } from "vitest";

import { legalActions } from "./actions";

const NOW = new Date("2026-07-21T10:00:00.000Z");
const FUTURE = "2026-07-21T12:00:00.000Z"; // after NOW
const PAST = "2026-07-21T08:00:00.000Z"; // before NOW

describe("legalActions", () => {
  it("PENDING offers confirm and cancel regardless of start time", () => {
    expect(legalActions("PENDING", FUTURE, NOW)).toEqual(["confirm", "cancel"]);
    expect(legalActions("PENDING", PAST, NOW)).toEqual(["confirm", "cancel"]);
  });

  it("CONFIRMED before start offers cancel and reschedule", () => {
    expect(legalActions("CONFIRMED", FUTURE, NOW)).toEqual(["cancel", "reschedule"]);
  });

  it("CONFIRMED at exactly start time counts as started", () => {
    expect(legalActions("CONFIRMED", NOW.toISOString(), NOW)).toEqual(["complete", "noShow"]);
  });

  it("CONFIRMED after start offers complete and no-show", () => {
    expect(legalActions("CONFIRMED", PAST, NOW)).toEqual(["complete", "noShow"]);
  });

  it("COMPLETED is terminal: no actions", () => {
    expect(legalActions("COMPLETED", PAST, NOW)).toEqual([]);
  });

  it("NO_SHOW is terminal: no actions", () => {
    expect(legalActions("NO_SHOW", PAST, NOW)).toEqual([]);
  });

  it("CANCELLED_BY_CUSTOMER is terminal: no actions", () => {
    expect(legalActions("CANCELLED_BY_CUSTOMER", FUTURE, NOW)).toEqual([]);
  });

  it("CANCELLED_BY_BUSINESS is terminal: no actions", () => {
    expect(legalActions("CANCELLED_BY_BUSINESS", FUTURE, NOW)).toEqual([]);
  });
});
