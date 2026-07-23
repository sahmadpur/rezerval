"use client";

import { addDays } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { toBakuDateString } from "@/lib/format";
import { cn } from "@/lib/utils";

const DAYS_AHEAD = 14;

/** The next `DAYS_AHEAD` calendar dates (Asia/Baku), starting today, as `YYYY-MM-DD` strings. */
export function nextBakuDates(days = DAYS_AHEAD): string[] {
  const today = new Date();
  return Array.from({ length: days }, (_, i) => toBakuDateString(addDays(today, i)));
}

export interface DateStripProps {
  /** `YYYY-MM-DD` selected date. */
  selected: string;
  onSelect: (date: string) => void;
  /** Dates (`YYYY-MM-DD`) already known to have zero open slots -- dimmed,
   * but stay real tappable buttons (the customer e2e happy path deliberately
   * clicks through closed days rather than assuming one is disabled).
   * Omit entries while their availability is still loading. */
  unavailableDates?: Set<string>;
  /** Earliest date with at least one open slot -- the one cell that may
   * carry the saffron "next available" signature (§3: reserved, never
   * decorative -- at most one cell is marked). */
  nextAvailableDate?: string;
  className?: string;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Horizontally-scrollable strip of the next 14 days (mobile-first: no
 * wrapping, swipe/scroll instead). Caspian day cells (§4.5): weekday cap
 * over the day number in the display face; selected = solid cobalt. Each
 * cell carries `data-testid="date-cell-YYYY-MM-DD"` (the e2e booking flow
 * iterates them probing for open slots) and stays a real enabled `<button>`
 * regardless of `unavailableDates`.
 *
 * Desktop gets scroll-edge fades + chevron buttons (no touch swipe to
 * discover more days); mobile relies on native swipe with scroll-snap.
 */
export function DateStrip({
  selected,
  onSelect,
  unavailableDates,
  nextAvailableDate,
  className,
}: DateStripProps) {
  const locale = useLocale();
  const t = useTranslations("public.booking");
  const dates = nextBakuDates();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  // Weekday caps are locale-formatted; day numbers come straight off the
  // `YYYY-MM-DD` string. Formatting at noon Baku time (+04:00, no DST)
  // pins the weekday to the intended calendar date on every machine.
  const weekdayFormat = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "Asia/Baku",
  });

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const updateEdges = () => {
      setEdges({
        start: el.scrollLeft > 4,
        end: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      });
    };

    updateEdges();
    el.addEventListener("scroll", updateEdges, { passive: true });
    window.addEventListener("resize", updateEdges);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      window.removeEventListener("resize", updateEdges);
    };
    // Re-measure when the number of cells changes (it doesn't today, but
    // keeps this correct if `DAYS_AHEAD` ever becomes a prop).
  }, [dates.length]);

  function scrollByStrip(direction: 1 | -1) {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: direction * el.clientWidth * 0.8,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  return (
    <div className={cn("relative", className)}>
      {edges.start && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-background to-transparent sm:w-12"
          aria-hidden
        />
      )}
      {edges.end && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-background to-transparent sm:w-12"
          aria-hidden
        />
      )}
      {edges.start && (
        <button
          type="button"
          aria-label={t("dateScrollPrevLabel")}
          onClick={() => scrollByStrip(-1)}
          className="absolute top-1/2 left-0.5 z-20 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
      )}
      {edges.end && (
        <button
          type="button"
          aria-label={t("dateScrollNextLabel")}
          onClick={() => scrollByStrip(1)}
          className="absolute top-1/2 right-0.5 z-20 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm transition-colors outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      )}
      <div
        ref={scrollerRef}
        className="scrollbar-none flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1"
      >
        {dates.map((date) => {
          const isSelected = date === selected;
          const isUnavailable = !isSelected && (unavailableDates?.has(date) ?? false);
          const isNextAvailable = !isSelected && date === nextAvailableDate;
          return (
            <button
              key={date}
              type="button"
              data-testid={`date-cell-${date}`}
              onClick={() => onSelect(date)}
              className={cn(
                "relative flex h-16 w-14 shrink-0 snap-start flex-col items-center justify-center gap-1 rounded-lg border transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                isSelected
                  ? "border-primary bg-primary text-primary-foreground"
                  : isNextAvailable
                    ? "border-saffron ring-1 ring-saffron/60 hover:border-saffron"
                    : "border-border bg-card hover:border-primary/40 hover:bg-muted/50",
                isUnavailable && "opacity-40",
              )}
            >
              {isNextAvailable && (
                <span
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-saffron"
                  aria-hidden
                />
              )}
              <span
                className={cn(
                  "text-[10px] font-medium tracking-wider uppercase",
                  isSelected ? "text-primary-foreground/80" : "text-muted-foreground",
                )}
              >
                {weekdayFormat.format(new Date(`${date}T12:00:00+04:00`))}
              </span>
              <span className="font-heading tnum text-lg leading-none font-semibold">
                {date.slice(8, 10)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
