"use client";

import { addDays } from "date-fns";
import { useLocale } from "next-intl";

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
  className?: string;
}

/**
 * Horizontally-scrollable strip of the next 14 days (mobile-first: no
 * wrapping, swipe/scroll instead). Caspian day cells (§4.5): weekday cap
 * over the day number in the display face; selected = solid cobalt. Each
 * cell carries `data-testid="date-cell-YYYY-MM-DD"` (the e2e booking flow
 * iterates them probing for open slots).
 */
export function DateStrip({ selected, onSelect, className }: DateStripProps) {
  const locale = useLocale();
  const dates = nextBakuDates();
  // Weekday caps are locale-formatted; day numbers come straight off the
  // `YYYY-MM-DD` string. Formatting at noon Baku time (+04:00, no DST)
  // pins the weekday to the intended calendar date on every machine.
  const weekdayFormat = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "Asia/Baku",
  });

  return (
    <div className={cn("flex gap-2 overflow-x-auto pb-1", className)}>
      {dates.map((date) => {
        const isSelected = date === selected;
        return (
          <button
            key={date}
            type="button"
            data-testid={`date-cell-${date}`}
            onClick={() => onSelect(date)}
            className={cn(
              "flex h-16 w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              isSelected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:border-primary/40 hover:bg-muted/50",
            )}
          >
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
  );
}
