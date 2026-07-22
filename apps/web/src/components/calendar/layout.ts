import type { CalendarBooking } from "./types";

export interface LaneAssignment {
  booking: CalendarBooking;
  laneIndex: number;
  laneCount: number;
}

/**
 * Greedy interval lane assignment for bookings sharing one grid column
 * (week view: several bookings can land on the same day; day view: mostly
 * one lane per staff column, but defends against overlapping data
 * anomalies too). Sorted by start time; each booking takes the first lane
 * whose previous occupant has already ended, else opens a new lane.
 * `laneCount` on each entry is the max concurrency *at that booking's own
 * time*, not the group's global lane total, so non-overlapping subgroups
 * don't get squeezed by an unrelated overlap elsewhere in the column.
 */
export function assignLanes(bookings: CalendarBooking[]): LaneAssignment[] {
  const withTimes = bookings.map((booking) => ({
    booking,
    start: new Date(booking.startsAtIso).getTime(),
    end: new Date(booking.endsAtIso).getTime(),
  }));
  withTimes.sort((a, b) => a.start - b.start);

  const laneEndTimes: number[] = [];
  const placed = withTimes.map(({ booking, start, end }) => {
    let lane = laneEndTimes.findIndex((endTime) => endTime <= start);
    if (lane === -1) {
      lane = laneEndTimes.length;
      laneEndTimes.push(end);
    } else {
      laneEndTimes[lane] = end;
    }
    return { booking, start, end, laneIndex: lane };
  });

  return placed.map((entry) => {
    const concurrentLanes = placed
      .filter((other) => other.start < entry.end && other.end > entry.start)
      .map((other) => other.laneIndex);
    const laneCount = Math.max(...concurrentLanes) + 1;
    return { booking: entry.booking, laneIndex: entry.laneIndex, laneCount };
  });
}
