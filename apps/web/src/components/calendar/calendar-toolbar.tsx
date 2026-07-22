"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export type CalendarView = "day" | "week";

export interface CalendarToolbarProps {
  view: CalendarView;
  onViewChange: (view: CalendarView) => void;
  /** Label for the currently visible range, already formatted by the caller. */
  rangeLabel: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  showCancelled: boolean;
  onShowCancelledChange: (value: boolean) => void;
}

export function CalendarToolbar({
  view,
  onViewChange,
  rangeLabel,
  onPrev,
  onNext,
  onToday,
  showCancelled,
  onShowCancelledChange,
}: CalendarToolbarProps) {
  const t = useTranslations("business.calendar");

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={onPrev} aria-label={t("prev")}>
          ‹
        </Button>
        <Button size="sm" variant="outline" onClick={onToday}>
          {t("today")}
        </Button>
        <Button size="sm" variant="outline" onClick={onNext} aria-label={t("next")}>
          ›
        </Button>
        <span className="font-ledger ml-2 text-sm font-medium">{rangeLabel}</span>
      </div>

      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Checkbox
            checked={showCancelled}
            onCheckedChange={(checked) => onShowCancelledChange(checked === true)}
          />
          {t("showCancelled")}
        </label>

        <div className="flex overflow-hidden rounded-lg border border-border">
          <button
            type="button"
            className={cn(
              "px-3 py-1 text-sm",
              view === "day" ? "bg-primary text-primary-foreground" : "bg-background",
            )}
            onClick={() => onViewChange("day")}
          >
            {t("dayView")}
          </button>
          <button
            type="button"
            className={cn(
              "px-3 py-1 text-sm",
              view === "week" ? "bg-primary text-primary-foreground" : "bg-background",
            )}
            onClick={() => onViewChange("week")}
          >
            {t("weekView")}
          </button>
        </div>
      </div>
    </div>
  );
}
