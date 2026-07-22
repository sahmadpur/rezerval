/**
 * Mirrors `BookingsService#assertWithinCancellationWindow`
 * (`apps/api/src/bookings/bookings.service.ts`): cancellable iff
 * `now < startsAt - cancellationPolicyHours`.
 */
export function cancellationCutoff(startsAtIso: string, cancellationPolicyHours: number): Date {
  return new Date(new Date(startsAtIso).getTime() - cancellationPolicyHours * 60 * 60 * 1000);
}

/**
 * `cancellationPolicyHours === null` means the API didn't tell us the
 * business's policy (see the `/bookings/mine` gap documented in
 * `adapter.ts`) -- treat that as "unknown", i.e. don't block the button
 * client-side. The server remains the sole authority either way: it always
 * re-checks the window and returns 403 `POLICY_WINDOW` if it's actually too
 * late, regardless of what the client decided to render.
 */
export function isWithinCancellationWindow(
  startsAtIso: string,
  cancellationPolicyHours: number | null,
  now: Date,
): boolean {
  if (cancellationPolicyHours === null) return true;
  return now < cancellationCutoff(startsAtIso, cancellationPolicyHours);
}
