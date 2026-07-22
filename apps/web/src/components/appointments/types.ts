import type { BookingStatus } from "@rezerval/shared";

export type { BookingStatus };

/**
 * View-model the appointments UI renders from. Adapted (see `adapter.ts`)
 * from whatever `GET /bookings/mine` actually returns today, which is
 * narrower than this shape -- see the "API gap" section of
 * `.superpowers/sdd/task-3.6-report.md`.
 */
export interface DisplayBooking {
  id: string;
  businessId: string;
  /** `null` when the API didn't tell us -- render a translated placeholder, never blank. */
  businessName: string | null;
  /** `null` when unknown -- callers must not link to `/b/[slug]` in that case. */
  businessSlug: string | null;
  serviceId: string;
  serviceName: string | null;
  staffId: string | null;
  staffName: string | null;
  startsAtIso: string;
  endsAtIso: string;
  status: BookingStatus;
  priceAzn: number;
  /**
   * Hours before `startsAtIso` after which cancel/reschedule are blocked.
   * `null` when the API didn't provide it -- treat as "unknown", i.e. don't
   * gate client-side (the server is always the final authority via 403
   * POLICY_WINDOW regardless of what the client renders).
   */
  cancellationPolicyHours: number | null;
}
