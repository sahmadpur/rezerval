import { describe, expect, it } from "vitest";

import { formatAzn, formatDdMmYyyy, formatTimeHHmm, toBakuDateString } from "./format";

describe("formatDdMmYyyy", () => {
  it("formats an ISO UTC midnight timestamp as the Asia/Baku calendar date (UTC+4)", () => {
    // 2026-07-21T00:00:00Z is already 04:00 on the 21st in Asia/Baku -- same
    // calendar day, unlike timestamps close to local midnight where a naive
    // UTC-only format would be off by one.
    expect(formatDdMmYyyy("2026-07-21T00:00:00.000Z")).toBe("21.07.2026");
  });

  it("rolls over to the next Baku calendar day for a late-UTC timestamp", () => {
    // 2026-07-21T21:00:00Z is 2026-07-22T01:00 in Asia/Baku (UTC+4).
    expect(formatDdMmYyyy("2026-07-21T21:00:00.000Z")).toBe("22.07.2026");
  });
});

describe("formatAzn", () => {
  it("formats with exactly two decimal places and the AZN suffix", () => {
    expect(formatAzn(30)).toBe("30.00 AZN");
    expect(formatAzn(5.4)).toBe("5.40 AZN");
  });
});

describe("formatTimeHHmm", () => {
  it("formats an ISO timestamp as Asia/Baku HH:mm (UTC+4)", () => {
    expect(formatTimeHHmm("2026-07-21T06:30:00.000Z")).toBe("10:30");
  });

  it("rolls over to the next Baku hour/day for a late-UTC timestamp", () => {
    expect(formatTimeHHmm("2026-07-21T21:15:00.000Z")).toBe("01:15");
  });
});

describe("toBakuDateString", () => {
  it("formats a Date as its Asia/Baku yyyy-MM-dd calendar date", () => {
    expect(toBakuDateString(new Date("2026-07-21T21:15:00.000Z"))).toBe("2026-07-22");
  });
});
