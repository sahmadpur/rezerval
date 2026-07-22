import { describe, expect, it } from "vitest";

import { normalizeWorkingHours } from "./adapter";

describe("normalizeWorkingHours", () => {
  it("passes the canonical nested shape through unchanged", () => {
    const raw = {
      businessHours: [{ weekday: 1, startMin: 540, endMin: 1080 }],
      staffOverrides: [
        { staffId: "s1", hours: [{ weekday: 2, startMin: 600, endMin: 1020 }] },
      ],
    };

    expect(normalizeWorkingHours(raw)).toEqual({
      businessHours: [{ weekday: 1, startMin: 540, endMin: 1080 }],
      staffOverrides: [
        { staffId: "s1", hours: [{ weekday: 2, startMin: 600, endMin: 1020 }] },
      ],
    });
  });

  it("groups a flat array with nullable staffId into businessHours + staffOverrides", () => {
    const raw = [
      { staffId: null, weekday: 1, startMin: 540, endMin: 1080 },
      { staffId: "s1", weekday: 1, startMin: 600, endMin: 1020 },
      { staffId: "s1", weekday: 2, startMin: 600, endMin: 1020 },
    ];

    const result = normalizeWorkingHours(raw);

    expect(result.businessHours).toEqual([{ weekday: 1, startMin: 540, endMin: 1080 }]);
    expect(result.staffOverrides).toEqual([
      {
        staffId: "s1",
        hours: [
          { weekday: 1, startMin: 600, endMin: 1020 },
          { weekday: 2, startMin: 600, endMin: 1020 },
        ],
      },
    ]);
  });

  it("returns empty arrays for missing/unrecognized input", () => {
    expect(normalizeWorkingHours(undefined)).toEqual({ businessHours: [], staffOverrides: [] });
    expect(normalizeWorkingHours(null)).toEqual({ businessHours: [], staffOverrides: [] });
  });
});
