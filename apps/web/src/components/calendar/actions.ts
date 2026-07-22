import type { BookingStatus } from "@rezerval/shared";

/** A legal owner-initiated transition for a booking in the calendar action sheet. */
export type BookingAction = "confirm" | "cancel" | "complete" | "noShow" | "reschedule";

/**
 * The set of legal actions for a booking given its current `status` and
 * whether `startsAtIso` has passed relative to `now`. Mirrors the API's
 * transition rules (`apps/api/src/bookings/bookings.service.ts`):
 *
 * - `PENDING` -> confirm or cancel (either side of `startsAt`).
 * - `CONFIRMED`, before start -> cancel or reschedule.
 * - `CONFIRMED`, at/after start -> complete or no-show (the API guards
 *   `complete`/`no-show` to only be legal once `startsAt` has passed).
 * - Any terminal status (`COMPLETED`, `NO_SHOW`, `CANCELLED_BY_*`) -> no
 *   actions; details only.
 */
export function legalActions(
  status: BookingStatus,
  startsAtIso: string,
  now: Date = new Date(),
): BookingAction[] {
  switch (status) {
    case "PENDING":
      return ["confirm", "cancel"];
    case "CONFIRMED": {
      const started = now.getTime() >= new Date(startsAtIso).getTime();
      return started ? ["complete", "noShow"] : ["cancel", "reschedule"];
    }
    default:
      return [];
  }
}
