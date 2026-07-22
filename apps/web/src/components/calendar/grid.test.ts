import { describe, expect, it } from "vitest";

import { bookingRowSpan, minutesToRowLine, rowCount } from "./grid";

const BOUNDS = { startMin: 480, endMin: 1200 }; // 08:00-20:00, 48 rows

describe("rowCount", () => {
  it("counts 15-minute rows across the bounds", () => {
    expect(rowCount(BOUNDS)).toBe(48);
  });
});

describe("minutesToRowLine", () => {
  it("maps the bounds start to line 1", () => {
    expect(minutesToRowLine(480, BOUNDS)).toBe(1);
  });

  it("maps 09:00 to line 5 (one hour in, 4 rows later)", () => {
    expect(minutesToRowLine(540, BOUNDS)).toBe(5);
  });
});

describe("bookingRowSpan", () => {
  it("spans a 30-minute booking across two rows", () => {
    expect(bookingRowSpan(540, 570, BOUNDS)).toEqual({ gridRowStart: 5, gridRowEnd: 7 });
  });

  it("clamps a booking that starts before the visible bounds", () => {
    expect(bookingRowSpan(400, 500, BOUNDS)).toEqual({ gridRowStart: 1, gridRowEnd: 2 });
  });

  it("clamps a booking that ends after the visible bounds", () => {
    expect(bookingRowSpan(1190, 1300, BOUNDS)).toEqual({ gridRowStart: 48, gridRowEnd: 49 });
  });
});
