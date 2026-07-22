"use client";

import { addDays } from "date-fns";

import { Button } from "@/components/ui/button";
import { formatDdMmYyyy, toBakuDateString } from "@/lib/format";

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

/** Horizontally-scrollable strip of the next 14 days (mobile-first: no
 * wrapping, swipe/scroll instead), each shown as `dd.MM` (Global Constraints
 * date format). */
export function DateStrip({ selected, onSelect, className }: DateStripProps) {
  const dates = nextBakuDates();

  return (
    <div className={`flex gap-2 overflow-x-auto pb-1 ${className ?? ""}`}>
      {dates.map((date) => {
        // `formatDdMmYyyy` expects an ISO timestamp; a bare `YYYY-MM-DD` at
        // local midnight parses fine for display purposes here since we
        // only read out the day/month, not the time.
        const label = formatDdMmYyyy(`${date}T00:00:00.000Z`).slice(0, 5);
        return (
          <Button
            key={date}
            type="button"
            variant={date === selected ? "default" : "outline"}
            size="sm"
            className="font-ledger h-10 shrink-0 px-3 text-sm"
            onClick={() => onSelect(date)}
          >
            {label}
          </Button>
        );
      })}
    </div>
  );
}
