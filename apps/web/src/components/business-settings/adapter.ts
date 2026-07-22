import type { NormalizedWorkingHours, StaffHoursOverride, WorkingHoursDay } from "./types";

function isWorkingHoursDay(value: unknown): value is WorkingHoursDay {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { weekday?: unknown }).weekday === "number" &&
    typeof (value as { startMin?: unknown }).startMin === "number" &&
    typeof (value as { endMin?: unknown }).endMin === "number"
  );
}

function toDay(row: unknown): WorkingHoursDay {
  const r = row as Record<string, unknown>;
  const day: WorkingHoursDay = {
    weekday: r.weekday as number,
    startMin: r.startMin as number,
    endMin: r.endMin as number,
  };
  if (typeof r.breakStartMin === "number") day.breakStartMin = r.breakStartMin;
  if (typeof r.breakEndMin === "number") day.breakEndMin = r.breakEndMin;
  return day;
}

/**
 * Normalizes the `workingHours` field of `GET /businesses/mine` into a single
 * canonical shape: `{ businessHours: WorkingHoursDay[], staffOverrides: StaffHoursOverride[] }`.
 *
 * The API contract documents this field as possibly landing in two different
 * shapes depending on how the backend nests it:
 *
 * 1. The canonical nested shape already:
 *    `{ businessHours: [...], staffOverrides: [{ staffId, hours: [...] }] }`
 *
 * 2. A flat array of day-rows where `staffId` is `null`/absent for a
 *    business-wide day and set to a staff id for that staff member's
 *    override day, e.g.
 *    `[{ staffId: null, weekday: 1, startMin: 540, endMin: 1080 }, { staffId: "s1", weekday: 1, ... }]`
 *
 * This adapter is the single place that absorbs that ambiguity — everything
 * downstream (the Hours tab, the weekly grid) only ever sees shape (1).
 */
export function normalizeWorkingHours(raw: unknown): NormalizedWorkingHours {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "businessHours" in raw) {
    const obj = raw as { businessHours?: unknown; staffOverrides?: unknown };
    const businessHours = Array.isArray(obj.businessHours)
      ? obj.businessHours.filter(isWorkingHoursDay).map(toDay)
      : [];
    const staffOverrides = Array.isArray(obj.staffOverrides)
      ? (obj.staffOverrides as unknown[])
          .filter(
            (entry): entry is { staffId: string; hours: unknown[] } =>
              !!entry &&
              typeof entry === "object" &&
              typeof (entry as { staffId?: unknown }).staffId === "string" &&
              Array.isArray((entry as { hours?: unknown }).hours),
          )
          .map((entry) => ({
            staffId: entry.staffId,
            hours: entry.hours.filter(isWorkingHoursDay).map(toDay),
          }))
      : [];
    return { businessHours, staffOverrides };
  }

  if (Array.isArray(raw)) {
    const businessHours: WorkingHoursDay[] = [];
    const byStaff = new Map<string, WorkingHoursDay[]>();

    for (const row of raw) {
      if (!row || typeof row !== "object") continue;
      const { staffId } = row as { staffId?: string | null };
      if (!isWorkingHoursDay(row)) continue;
      const day = toDay(row);
      if (staffId) {
        const list = byStaff.get(staffId) ?? [];
        list.push(day);
        byStaff.set(staffId, list);
      } else {
        businessHours.push(day);
      }
    }

    const staffOverrides: StaffHoursOverride[] = Array.from(byStaff.entries()).map(
      ([staffId, hours]) => ({ staffId, hours }),
    );
    return { businessHours, staffOverrides };
  }

  return { businessHours: [], staffOverrides: [] };
}
