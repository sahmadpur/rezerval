"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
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

/**
 * Slim calendar toolbar row (§4.9): date nav + "Today" on the left with the
 * tnum range label, cancelled toggle + segmented Day/Week control on the
 * right. The walk-in CTA lives in the app-shell topbar (see
 * `CalendarShell`'s `ShellActions` usage), not here.
 */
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
        <div className="flex items-center gap-1">
          <Button size="icon-sm" variant="outline" onClick={onPrev} aria-label={t("prev")}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button size="sm" variant="outline" onClick={onToday}>
            {t("today")}
          </Button>
          <Button size="icon-sm" variant="outline" onClick={onNext} aria-label={t("next")}>
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
        <span className="tnum ml-1 font-heading text-sm font-medium">{rangeLabel}</span>
      </div>

      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Checkbox
            checked={showCancelled}
            onCheckedChange={(checked) => onShowCancelledChange(checked === true)}
          />
          {t("showCancelled")}
        </label>

        <div className="flex overflow-hidden rounded-md border border-border p-0.5">
          <button
            type="button"
            aria-pressed={view === "day"}
            className={cn(
              "rounded-[5px] px-3 py-1 text-sm font-medium transition-colors",
              view === "day"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onViewChange("day")}
          >
            {t("dayView")}
          </button>
          <button
            type="button"
            aria-pressed={view === "week"}
            className={cn(
              "rounded-[5px] px-3 py-1 text-sm font-medium transition-colors",
              view === "week"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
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
