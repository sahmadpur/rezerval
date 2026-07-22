"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { formatTimeHHmm } from "@/lib/format";
import {
  isNotAcceptingSlotsResponse,
  type AvailabilitySlot,
  type SlotsResponse,
} from "@/lib/public-types";

export interface SlotButtonProps {
  slot: AvailabilitySlot;
  selected?: boolean;
  onSelect: (slot: AvailabilitySlot) => void;
}

/** A single `HH:mm` (Asia/Baku) slot button -- factored out of the grid so
 * the SLOT_TAKEN "alternatives" list can render identical buttons. */
export function SlotButton({ slot, selected = false, onSelect }: SlotButtonProps) {
  return (
    <Button
      type="button"
      variant={selected ? "default" : "outline"}
      size="sm"
      className="font-ledger h-9 w-full text-sm"
      onClick={() => onSelect(slot)}
    >
      {formatTimeHHmm(slot.startsAtIso)}
    </Button>
  );
}

export interface SlotGridProps {
  /** Business slug -- `GET /public/businesses/:slug/slots`. */
  slug: string;
  serviceId: string;
  /** `YYYY-MM-DD`, Asia/Baku calendar date. */
  date: string;
  /** Omit for "any staff member". */
  staffId?: string;
  /** The currently-selected slot's `startsAtIso`, if any -- highlights the matching button. */
  selectedStartsAtIso?: string;
  onSelect: (slot: AvailabilitySlot) => void;
  className?: string;
}

type FetchState =
  | { status: "error" }
  | { status: "notAccepting" }
  | { status: "ready"; slots: AvailabilitySlot[] };

/**
 * Self-contained, reusable slot picker: fetches `GET
 * /public/businesses/:slug/slots?serviceId=&date=&staffId=` itself whenever
 * its props change and renders the results as tappable `HH:mm` (Asia/Baku)
 * buttons. Deliberately owns its own fetch (rather than taking slots as a
 * prop) so a future consumer -- e.g. the customer reschedule flow -- can
 * drop it in with just `slug`/`serviceId`/`date`/`staffId`/`onSelect`.
 *
 * Handles both `GET .../slots` response shapes: a plain array of slots, or
 * `{ acceptingBookings: false, slots: [] }` when the business isn't ACTIVE.
 */
export function SlotGrid({
  slug,
  serviceId,
  date,
  staffId,
  selectedStartsAtIso,
  onSelect,
  className,
}: SlotGridProps) {
  const t = useTranslations("public.booking");

  // `requestKey` identifies which `slug`/`serviceId`/`date`/`staffId`
  // combination `result` was fetched for. Tagging the result (rather than
  // synchronously resetting to a "loading" state at the top of the effect)
  // keeps every `setState` call inside the effect's async `.then`/`.catch`
  // callbacks -- calling `setState` synchronously during the effect body
  // itself trips `react-hooks/set-state-in-effect`. "Loading" is then a
  // *derived* value: true whenever the latest result doesn't match the
  // current props yet.
  const requestKey = `${slug}|${serviceId}|${date}|${staffId ?? ""}`;
  const [result, setResult] = useState<{ key: string; state: FetchState } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const params = new URLSearchParams({ serviceId, date });
    if (staffId) params.set("staffId", staffId);

    apiFetch<SlotsResponse>(`/public/businesses/${slug}/slots?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setResult({
          key: requestKey,
          state: isNotAcceptingSlotsResponse(res)
            ? { status: "notAccepting" }
            : { status: "ready", slots: res },
        });
      })
      .catch(() => {
        if (!cancelled) setResult({ key: requestKey, state: { status: "error" } });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, serviceId, date, staffId, requestKey]);

  const state: FetchState | { status: "loading" } =
    result?.key === requestKey ? result.state : { status: "loading" };

  if (state.status === "loading") {
    return <p className="text-sm text-muted-foreground">{t("loadingSlots")}</p>;
  }

  if (state.status === "error") {
    return <p className="text-sm text-destructive">{t("slotsLoadError")}</p>;
  }

  if (state.status === "notAccepting") {
    return <p className="text-sm text-destructive">{t("notAcceptingError")}</p>;
  }

  if (state.slots.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("noSlots")}</p>;
  }

  return (
    <div className={`grid grid-cols-3 gap-2 sm:grid-cols-4 ${className ?? ""}`}>
      {state.slots.map((slot) => (
        <SlotButton
          key={`${slot.startsAtIso}-${slot.staffId ?? "any"}`}
          slot={slot}
          selected={slot.startsAtIso === selectedStartsAtIso}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}
