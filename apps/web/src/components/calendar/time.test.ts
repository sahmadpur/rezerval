import { describe, expect, it } from "vitest";

import {
  addBakuDays,
  bakuDateKey,
  cellToIso,
  isoToBakuMinutes,
  minutesToLabel,
  snapToRow,
  startOfBakuWeek,
} from "./time";

describe("cellToIso / isoToBakuMinutes", () => {
  it("round-trips a Baku wall-clock time to UTC ISO and back", () => {
    // Baku is UTC+4, no DST: 09:00 local == 05:00 UTC.
    const iso = cellToIso("2026-07-21", 9 * 60);
    expect(iso).toBe("2026-07-21T05:00:00.000Z");
    expect(isoToBakuMinutes(iso)).toBe(9 * 60);
  });

  it("handles a time near local midnight correctly", () => {
    const iso = cellToIso("2026-07-21", 0);
    expect(iso).toBe("2026-07-20T20:00:00.000Z");
  });
});

describe("bakuDateKey", () => {
  it("derives the Baku calendar date from a UTC instant that has already rolled to the next local day", () => {
    // 21:00 UTC == 01:00 next day in Baku (UTC+4).
    expect(bakuDateKey(new Date("2026-07-20T21:00:00.000Z"))).toBe("2026-07-21");
  });
});

describe("addBakuDays", () => {
  it("adds calendar days", () => {
    expect(addBakuDays("2026-07-21", 1)).toBe("2026-07-22");
    expect(addBakuDays("2026-07-21", -1)).toBe("2026-07-20");
  });
});

describe("startOfBakuWeek", () => {
  it("returns the Monday of the week (2026-07-21 is a Tuesday)", () => {
    expect(startOfBakuWeek("2026-07-21")).toBe("2026-07-20");
  });

  it("a Monday maps to itself", () => {
    expect(startOfBakuWeek("2026-07-20")).toBe("2026-07-20");
  });
});

describe("minutesToLabel", () => {
  it("formats HH:mm", () => {
    expect(minutesToLabel(0)).toBe("00:00");
    expect(minutesToLabel(9 * 60 + 5)).toBe("09:05");
    expect(minutesToLabel(23 * 60 + 45)).toBe("23:45");
  });
});

describe("snapToRow", () => {
  it("snaps to the nearest 15-minute boundary", () => {
    expect(snapToRow(547, 480, 1200)).toBe(540);
    expect(snapToRow(553, 480, 1200)).toBe(555);
  });

  it("clamps within [min, max)", () => {
    expect(snapToRow(0, 480, 1200)).toBe(480);
    expect(snapToRow(1440, 480, 1200)).toBe(1185);
  });
});
