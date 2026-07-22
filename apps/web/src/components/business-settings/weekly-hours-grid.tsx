"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";

import { formatMinutes, TIME_OPTIONS_MIN } from "./time-options";
import type { WorkingHoursDay } from "./types";

/** Display order Monday-first; `weekday` values themselves stay 0 (Sunday) .. 6 (Saturday). */
const WEEKDAY_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const DEFAULT_START_MIN = 540; // 09:00
const DEFAULT_END_MIN = 1080; // 18:00
const DEFAULT_BREAK_MIN = 30;

interface DayState {
  startMin: number;
  endMin: number;
  breakStartMin?: number;
  breakEndMin?: number;
}

function buildInitialState(days: WorkingHoursDay[]): Record<number, DayState> {
  const state: Record<number, DayState> = {};
  for (const day of days) {
    state[day.weekday] = {
      startMin: day.startMin,
      endMin: day.endMin,
      breakStartMin: day.breakStartMin,
      breakEndMin: day.breakEndMin,
    };
  }
  return state;
}

/**
 * Keeps a day's break inside `[startMin, endMin]` after the start/end times
 * change. Shrinking the working window can otherwise strand the break
 * outside it (or invert it) since the break selects only validate against
 * each other, not against a *new* start/end. If the break no longer fits at
 * all, it's dropped rather than emitted as an invalid range.
 */
function clampBreak(day: DayState): DayState {
  if (day.breakStartMin === undefined || day.breakEndMin === undefined) return day;

  const breakStartMin = Math.max(day.breakStartMin, day.startMin);
  const breakEndMin = Math.min(day.breakEndMin, day.endMin);

  if (breakStartMin >= breakEndMin) {
    return { startMin: day.startMin, endMin: day.endMin };
  }

  return { ...day, breakStartMin, breakEndMin };
}

/** Derives the `WorkingHoursDay[]` payload (open days only) from the internal state map. */
function toDays(state: Record<number, DayState>): WorkingHoursDay[] {
  return WEEKDAY_DISPLAY_ORDER.filter((weekday) => state[weekday] !== undefined).map((weekday) => {
    const day = state[weekday];
    const result: WorkingHoursDay = { weekday, startMin: day.startMin, endMin: day.endMin };
    if (day.breakStartMin !== undefined && day.breakEndMin !== undefined) {
      result.breakStartMin = day.breakStartMin;
      result.breakEndMin = day.breakEndMin;
    }
    return result;
  });
}

const selectClassName =
  "font-ledger h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export interface WeeklyHoursGridProps {
  /** Initial open days. The grid manages its own state after mount; pass a `key` prop from the parent to reset it. */
  defaultValue?: WorkingHoursDay[];
  /** Called with the full, up-to-date day list (integer minutes-from-midnight) on every change. */
  onChange: (days: WorkingHoursDay[]) => void;
  idPrefix: string;
}

export function WeeklyHoursGrid({ defaultValue = [], onChange, idPrefix }: WeeklyHoursGridProps) {
  const t = useTranslations("businessSettings.hours");
  const tWeekday = useTranslations("businessSettings.hours.weekdayFull");

  const [days, setDays] = useState<Record<number, DayState>>(() => buildInitialState(defaultValue));

  function commit(next: Record<number, DayState>) {
    setDays(next);
    onChange(toDays(next));
  }

  function toggleDay(weekday: number, open: boolean) {
    const next = { ...days };
    if (open) {
      next[weekday] = { startMin: DEFAULT_START_MIN, endMin: DEFAULT_END_MIN };
    } else {
      delete next[weekday];
    }
    commit(next);
  }

  function updateDay(weekday: number, patch: Partial<DayState>) {
    const current = days[weekday];
    if (!current) return;
    commit({ ...days, [weekday]: clampBreak({ ...current, ...patch }) });
  }

  function toggleBreak(weekday: number, hasBreak: boolean) {
    const current = days[weekday];
    if (!current) return;
    if (hasBreak) {
      const breakStartMin = current.startMin;
      const breakEndMin = Math.min(current.startMin + DEFAULT_BREAK_MIN, current.endMin);
      updateDay(weekday, { breakStartMin, breakEndMin });
    } else {
      commit({
        ...days,
        [weekday]: { startMin: current.startMin, endMin: current.endMin },
      });
    }
  }

  return (
    <div className="flex flex-col divide-y divide-border">
      {WEEKDAY_DISPLAY_ORDER.map((weekday) => {
        const dayLabel = tWeekday(String(weekday));
        const state = days[weekday];
        const rowId = `${idPrefix}-day-${weekday}`;
        const hasBreak = state?.breakStartMin !== undefined && state?.breakEndMin !== undefined;

        return (
          <div
            key={weekday}
            className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:gap-4"
          >
            <div className="flex items-center gap-2 sm:w-36 sm:shrink-0">
              <Switch
                id={`${rowId}-toggle`}
                aria-label={dayLabel}
                checked={!!state}
                onCheckedChange={(checked) => toggleDay(weekday, checked)}
              />
              <label htmlFor={`${rowId}-toggle`} className="text-sm font-medium">
                {dayLabel}
              </label>
            </div>

            {state ? (
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <select
                  id={`${rowId}-start`}
                  aria-label={`${t("startLabel")} ${dayLabel}`}
                  className={selectClassName}
                  value={state.startMin}
                  onChange={(e) => updateDay(weekday, { startMin: Number(e.target.value) })}
                >
                  {TIME_OPTIONS_MIN.filter((m) => m < state.endMin).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>
                <span className="text-muted-foreground">–</span>
                <select
                  id={`${rowId}-end`}
                  aria-label={`${t("endLabel")} ${dayLabel}`}
                  className={selectClassName}
                  value={state.endMin}
                  onChange={(e) => updateDay(weekday, { endMin: Number(e.target.value) })}
                >
                  {TIME_OPTIONS_MIN.filter((m) => m > state.startMin).map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m)}
                    </option>
                  ))}
                </select>

                <label
                  htmlFor={`${rowId}-hasBreak`}
                  className="ml-0 flex items-center gap-1.5 text-sm text-muted-foreground sm:ml-2"
                >
                  <Checkbox
                    id={`${rowId}-hasBreak`}
                    checked={hasBreak}
                    onCheckedChange={(checked) => toggleBreak(weekday, checked === true)}
                  />
                  {t("addBreak")}
                </label>

                {hasBreak && state.breakStartMin !== undefined && state.breakEndMin !== undefined && (
                  <>
                    <select
                      aria-label={`${t("breakStartLabel")} ${dayLabel}`}
                      className={selectClassName}
                      value={state.breakStartMin}
                      onChange={(e) => updateDay(weekday, { breakStartMin: Number(e.target.value) })}
                    >
                      {TIME_OPTIONS_MIN.filter(
                        (m) => m >= state.startMin && m < (state.breakEndMin ?? state.endMin),
                      ).map((m) => (
                        <option key={m} value={m}>
                          {formatMinutes(m)}
                        </option>
                      ))}
                    </select>
                    <span className="text-muted-foreground">–</span>
                    <select
                      aria-label={`${t("breakEndLabel")} ${dayLabel}`}
                      className={selectClassName}
                      value={state.breakEndMin}
                      onChange={(e) => updateDay(weekday, { breakEndMin: Number(e.target.value) })}
                    >
                      {TIME_OPTIONS_MIN.filter(
                        (m) => m > (state.breakStartMin ?? state.startMin) && m <= state.endMin,
                      ).map((m) => (
                        <option key={m} value={m}>
                          {formatMinutes(m)}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">{t("closed")}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
