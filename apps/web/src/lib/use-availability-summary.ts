"use client";

import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/api";
import {
  isNotAcceptingSummaryResponse,
  type AvailabilitySummaryResponse,
} from "@/lib/public-types";

export interface AvailabilitySummaryState {
  status: "loading" | "error" | "ready";
  /** Dates (`yyyy-MM-dd`) in the requested range known to have zero open
   * slots. Empty while loading or on error -- callers should treat unknown
   * as "don't dim", not "assume empty". */
  unavailableDates: Set<string>;
  /** Earliest date in the range with at least one open slot, if any. */
  nextAvailableDate: string | undefined;
}

const EMPTY_UNAVAILABLE = new Set<string>();

/**
 * Fetches `GET .../slots/availability-summary?serviceId&from&to&staffId`
 * once per `slug`/`serviceId`/`staffId`/date-range change and reduces it to
 * what the booking wizard's date step needs: which dates are empty, and
 * which one is the earliest with an open slot (the saffron "next available"
 * signature). Lifted out of `DateStrip` -- rather than each consumer fetching
 * its own copy -- because `SlotGrid`'s "jump to next available" CTA needs the
 * same `nextAvailableDate` the date strip uses for its dot.
 */
export function useAvailabilitySummary(
  slug: string,
  serviceId: string,
  dates: readonly string[],
  staffId?: string,
): AvailabilitySummaryState {
  const from = dates[0];
  const to = dates[dates.length - 1];
  const requestKey = `${slug}|${serviceId}|${from}|${to}|${staffId ?? ""}`;
  const [result, setResult] = useState<{
    key: string;
    state: AvailabilitySummaryState;
  } | null>(null);

  useEffect(() => {
    if (!serviceId || !from || !to) return;
    let cancelled = false;

    const params = new URLSearchParams({ serviceId, from, to });
    if (staffId) params.set("staffId", staffId);

    apiFetch<AvailabilitySummaryResponse>(
      `/public/businesses/${slug}/slots/availability-summary?${params.toString()}`,
    )
      .then((res) => {
        if (cancelled) return;
        const days = isNotAcceptingSummaryResponse(res) ? [] : res;
        setResult({
          key: requestKey,
          state: {
            status: "ready",
            unavailableDates: new Set(days.filter((d) => !d.hasSlots).map((d) => d.date)),
            nextAvailableDate: days.find((d) => d.hasSlots)?.date,
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setResult({
            key: requestKey,
            state: {
              status: "error",
              unavailableDates: EMPTY_UNAVAILABLE,
              nextAvailableDate: undefined,
            },
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [slug, serviceId, from, to, staffId, requestKey]);

  if (!serviceId || !from || !to) {
    return { status: "ready", unavailableDates: EMPTY_UNAVAILABLE, nextAvailableDate: undefined };
  }

  return result?.key === requestKey
    ? result.state
    : { status: "loading", unavailableDates: EMPTY_UNAVAILABLE, nextAvailableDate: undefined };
}
