"use client";

import { workingHoursSchema, type WorkingHoursInput } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface WorkingHoursRow {
  weekday: number;
  enabled: boolean;
  startMin: number;
  endMin: number;
  breakEnabled: boolean;
  breakStartMin: number;
  breakEndMin: number;
}

// Displayed Monday (1) through Sunday (0), matching the typical business
// week. `weekday` values follow JS `Date#getDay()` (0 = Sunday).
const DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function defaultRow(weekday: number): WorkingHoursRow {
  const isWeekday = weekday >= 1 && weekday <= 5;
  return {
    weekday,
    enabled: isWeekday,
    startMin: 9 * 60,
    endMin: 18 * 60,
    breakEnabled: false,
    breakStartMin: 13 * 60,
    breakEndMin: 14 * 60,
  };
}

export function defaultWorkingHoursRows(): WorkingHoursRow[] {
  return DISPLAY_ORDER.map(defaultRow);
}

const TIME_OPTIONS: { value: number; label: string }[] = Array.from({ length: 96 }, (_, i) => {
  const minutes = i * 15;
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return { value: minutes, label: `${hh}:${mm}` };
});

function TimeSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TIME_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={String(opt.value)}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export interface StepWorkingHoursProps {
  defaultValues?: WorkingHoursRow[];
  onNext: (rows: WorkingHoursRow[]) => void | Promise<void>;
  onBack: () => void;
}

export function StepWorkingHours({ defaultValues, onNext, onBack }: StepWorkingHoursProps) {
  const t = useTranslations("business.register.workingHours");
  const tWizard = useTranslations("business.register");
  const [rows, setRows] = useState<WorkingHoursRow[]>(defaultValues ?? defaultWorkingHoursRows());
  const [error, setError] = useState<string | null>(null);

  function updateRow(weekday: number, patch: Partial<WorkingHoursRow>) {
    setRows((prev) => prev.map((row) => (row.weekday === weekday ? { ...row, ...patch } : row)));
  }

  function copyMondayToAll() {
    const monday = rows.find((row) => row.weekday === 1);
    if (!monday) return;
    setRows((prev) =>
      prev.map((row) =>
        row.enabled
          ? {
              ...row,
              startMin: monday.startMin,
              endMin: monday.endMin,
              breakEnabled: monday.breakEnabled,
              breakStartMin: monday.breakStartMin,
              breakEndMin: monday.breakEndMin,
            }
          : row,
      ),
    );
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const enabledRows = rows.filter((row) => row.enabled);
    if (enabledRows.length === 0) {
      setError(t("noDaysError"));
      return;
    }

    const payload: WorkingHoursInput[] = enabledRows.map((row) => ({
      weekday: row.weekday,
      startMin: row.startMin,
      endMin: row.endMin,
      ...(row.breakEnabled
        ? { breakStartMin: row.breakStartMin, breakEndMin: row.breakEndMin }
        : {}),
    }));

    for (const entry of payload) {
      const result = workingHoursSchema.safeParse(entry);
      if (!result.success) {
        setError(t("invalidRangeError"));
        return;
      }
    }

    setError(null);
    onNext(rows);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <Button type="button" variant="outline" size="sm" className="self-start" onClick={copyMondayToAll}>
        {t("copyMondayToAll")}
      </Button>

      {DISPLAY_ORDER.map((weekday) => {
        const row = rows.find((r) => r.weekday === weekday)!;
        return (
          <div key={weekday} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <label className="flex items-center gap-2">
              <Checkbox
                checked={row.enabled}
                onCheckedChange={(checked) => updateRow(weekday, { enabled: checked === true })}
              />
              <span className="text-sm font-medium">{t(`weekday${weekday}`)}</span>
            </label>

            {row.enabled && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`wh-${weekday}-start`}>{t("startLabel")}</Label>
                    <TimeSelect
                      id={`wh-${weekday}-start`}
                      value={row.startMin}
                      onChange={(v) => updateRow(weekday, { startMin: v })}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`wh-${weekday}-end`}>{t("endLabel")}</Label>
                    <TimeSelect
                      id={`wh-${weekday}-end`}
                      value={row.endMin}
                      onChange={(v) => updateRow(weekday, { endMin: v })}
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={row.breakEnabled}
                    onCheckedChange={(checked) =>
                      updateRow(weekday, { breakEnabled: checked === true })
                    }
                  />
                  <span className="text-sm">{t("breakToggle")}</span>
                </label>

                {row.breakEnabled && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`wh-${weekday}-breakStart`}>{t("breakStartLabel")}</Label>
                      <TimeSelect
                        id={`wh-${weekday}-breakStart`}
                        value={row.breakStartMin}
                        onChange={(v) => updateRow(weekday, { breakStartMin: v })}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`wh-${weekday}-breakEnd`}>{t("breakEndLabel")}</Label>
                      <TimeSelect
                        id={`wh-${weekday}-breakEnd`}
                        value={row.breakEndMin}
                        onChange={(v) => updateRow(weekday, { breakEndMin: v })}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="mt-2 flex gap-3">
        <Button type="button" variant="outline" onClick={onBack} className="h-10 flex-1">
          {tWizard("back")}
        </Button>
        <Button type="submit" className="h-10 flex-1">
          {tWizard("next")}
        </Button>
      </div>
    </form>
  );
}
