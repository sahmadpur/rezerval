"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { formatDdMmFromDateString, formatTimeHHmm } from "@/lib/format";
import {
  isNotAcceptingSlotsResponse,
  type AvailabilitySlot,
  type SlotsResponse,
} from "@/lib/public-types";
import { cn } from "@/lib/utils";

export interface SlotButtonProps {
  slot: AvailabilitySlot;
  selected?: boolean;
  /** §3 signature: the earliest open slot gets a saffron outline + dot. */
  nextAvailable?: boolean;
  onSelect: (slot: AvailabilitySlot) => void;
}

/** A single `HH:mm` (Asia/Baku) slot button -- factored out of the grid so
 * the SLOT_TAKEN "alternatives" list can render identical buttons. Stays a
 * real `<button>` whose accessible text is exactly `HH:MM` (hard e2e
 * contract) -- the saffron next-available dot is aria-hidden. */
export function SlotButton({ slot, selected = false, nextAvailable = false, onSelect }: SlotButtonProps) {
  const marked = nextAvailable && !selected;
  return (
    <Button
      type="button"
      variant={selected ? "default" : "outline"}
      size="sm"
      className={cn(
        "font-heading tnum h-11 w-full text-sm font-medium",
        marked && "border-saffron ring-1 ring-saffron/60 hover:border-saffron",
      )}
      onClick={() => onSelect(slot)}
    >
      {marked && <span className="size-1.5 shrink-0 rounded-full bg-saffron" aria-hidden />}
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
  /** Earliest date (within the wizard's date-strip range) with at least one
   * open slot -- powers the "jump to next available date" empty-state CTA
   * below, so picking an empty date isn't a dead end. */
  nextAvailableDate?: string;
  onJumpToDate?: (date: string) => void;
  className?: string;
}

type FetchState =
  | { status: "error" }
  | { status: "notAccepting" }
  | { status: "ready"; slots: AvailabilitySlot[] };

/** Daypart buckets (§4.5): Morning < 12:00 ≤ Afternoon < 17:00 ≤ Evening,
 * by Asia/Baku wall-clock hour. Keys live under `public.booking`. */
const DAYPARTS = [
  { key: "daypartMorning", fromHour: 0, toHour: 12 },
  { key: "daypartAfternoon", fromHour: 12, toHour: 17 },
  { key: "daypartEvening", fromHour: 17, toHour: 24 },
] as const;

function bakuHour(iso: string): number {
  return Number(formatTimeHHmm(iso).slice(0, 2));
}

/**
 * Self-contained, reusable slot picker: fetches `GET
 * /public/businesses/:slug/slots?serviceId=&date=&staffId=` itself whenever
 * its props change and renders the results as tappable `HH:mm` (Asia/Baku)
 * buttons grouped Morning/Afternoon/Evening. Deliberately owns its own
 * fetch (rather than taking slots as a prop) so a future consumer -- e.g.
 * the customer reschedule flow -- can drop it in with just
 * `slug`/`serviceId`/`date`/`staffId`/`onSelect`.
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
  nextAvailableDate,
  onJumpToDate,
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
    return (
      <div className={cn("flex flex-col gap-4", className)} role="status" aria-live="polite">
        <span className="sr-only">{t("loadingSlots")}</span>
        {[0, 1].map((group) => (
          <div key={group} className="flex flex-col gap-2" aria-hidden>
            <div className="h-3 w-16 animate-pulse rounded bg-muted" />
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-11 animate-pulse rounded-md bg-muted" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (state.status === "error") {
    return <p className="text-sm text-destructive">{t("slotsLoadError")}</p>;
  }

  if (state.status === "notAccepting") {
    return <p className="text-sm text-destructive">{t("notAcceptingError")}</p>;
  }

  if (state.slots.length === 0) {
    const canJump = !!nextAvailableDate && nextAvailableDate !== date && !!onJumpToDate;
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{t("noSlots")}</p>
        {canJump && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start border-saffron/60 hover:border-saffron"
            onClick={() => onJumpToDate!(nextAvailableDate!)}
          >
            <span className="size-1.5 shrink-0 rounded-full bg-saffron" aria-hidden />
            {t("goToNextAvailableCta", { date: formatDdMmFromDateString(nextAvailableDate!) })}
          </Button>
        )}
      </div>
    );
  }

  // Earliest open slot = the day's "next available" moment (§3). ISO
  // timestamps in one shared format compare lexicographically.
  const earliestSlot = state.slots.reduce(
    (min, slot) => (slot.startsAtIso < min.startsAtIso ? slot : min),
    state.slots[0],
  );

  const groups = DAYPARTS.map(({ key, fromHour, toHour }) => ({
    key,
    slots: state.slots.filter((slot) => {
      const hour = bakuHour(slot.startsAtIso);
      return hour >= fromHour && hour < toHour;
    }),
  })).filter((group) => group.slots.length > 0);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-2">
          <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
            {t(group.key)}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {group.slots.map((slot) => (
              <SlotButton
                key={`${slot.startsAtIso}-${slot.staffId ?? "any"}`}
                slot={slot}
                selected={slot.startsAtIso === selectedStartsAtIso}
                nextAvailable={slot === earliestSlot}
                onSelect={onSelect}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
