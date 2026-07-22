import type { DayBounds } from "./adapter";
import { ROW_MINUTES } from "./time";

/** Total number of 15-min rows spanning `bounds`. */
export function rowCount(bounds: DayBounds): number {
  return Math.max(0, Math.ceil((bounds.endMin - bounds.startMin) / ROW_MINUTES));
}

/** 1-based CSS `grid-row` line for a minutes-from-midnight value within `bounds`. */
export function minutesToRowLine(minutes: number, bounds: DayBounds): number {
  return Math.round((minutes - bounds.startMin) / ROW_MINUTES) + 1;
}

export interface RowSpan {
  gridRowStart: number;
  gridRowEnd: number;
}

/**
 * `[gridRowStart, gridRowEnd)` CSS grid-row lines for a booking spanning
 * `[startMinutes, endMinutes)`, clamped into the visible `bounds` (a
 * booking that starts before opening or runs past closing still renders,
 * clipped at the grid's edge, rather than disappearing).
 */
export function bookingRowSpan(
  startMinutes: number,
  endMinutes: number,
  bounds: DayBounds,
): RowSpan {
  const clampedStart = Math.min(Math.max(startMinutes, bounds.startMin), bounds.endMin - ROW_MINUTES);
  const clampedEnd = Math.min(Math.max(endMinutes, clampedStart + ROW_MINUTES), bounds.endMin);
  const gridRowStart = minutesToRowLine(clampedStart, bounds);
  const gridRowEnd = Math.max(minutesToRowLine(clampedEnd, bounds), gridRowStart + 1);
  return { gridRowStart, gridRowEnd };
}
