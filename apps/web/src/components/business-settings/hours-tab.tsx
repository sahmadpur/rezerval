"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ApiError, apiFetch } from "@/lib/api";

import type { BusinessOwnerStaffDto, NormalizedWorkingHours, WorkingHoursDay } from "./types";
import { WeeklyHoursGrid } from "./weekly-hours-grid";

export interface HoursTabProps {
  workingHours: NormalizedWorkingHours;
  staff: BusinessOwnerStaffDto[];
  onSaved: (workingHours: NormalizedWorkingHours) => void;
}

export function HoursTab({ workingHours, staff, onSaved }: HoursTabProps) {
  const t = useTranslations("businessSettings.hours");
  const tCommon = useTranslations("common");

  const [businessHours, setBusinessHours] = useState<WorkingHoursDay[]>(workingHours.businessHours);
  const [overridesMap, setOverridesMap] = useState<Record<string, WorkingHoursDay[]>>(() => {
    const map: Record<string, WorkingHoursDay[]> = {};
    for (const override of workingHours.staffOverrides) {
      map[override.staffId] = override.hours;
    }
    return map;
  });
  const [selectedStaffId, setSelectedStaffId] = useState<string>(staff[0]?.id ?? "");
  const [submitting, setSubmitting] = useState(false);

  // Reconcile with the live staff list: a staff member deleted elsewhere
  // (e.g. the Staff tab) must not leave a stale override behind, either in
  // the save payload or as a dangling selection in the picker below. This
  // follows React's documented "adjust state during render" pattern rather
  // than a useEffect, so the stale state never actually commits/paints
  // (see https://react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [prevStaff, setPrevStaff] = useState(staff);
  if (staff !== prevStaff) {
    setPrevStaff(staff);
    const staffIds = new Set(staff.map((member) => member.id));

    setOverridesMap((prev) => {
      const staleIds = Object.keys(prev).filter((staffId) => !staffIds.has(staffId));
      if (staleIds.length === 0) return prev;
      const next = { ...prev };
      for (const staffId of staleIds) delete next[staffId];
      return next;
    });

    setSelectedStaffId((prev) => (prev && staffIds.has(prev) ? prev : (staff[0]?.id ?? "")));
  }

  const customEnabled = Object.prototype.hasOwnProperty.call(overridesMap, selectedStaffId);

  function toggleCustom(enabled: boolean) {
    if (!selectedStaffId) return;
    setOverridesMap((prev) => {
      const next = { ...prev };
      if (enabled) {
        next[selectedStaffId] = prev[selectedStaffId] ?? businessHours;
      } else {
        delete next[selectedStaffId];
      }
      return next;
    });
  }

  async function handleSave() {
    setSubmitting(true);
    try {
      const staffOverrides = Object.entries(overridesMap).map(([staffId, hours]) => ({
        staffId,
        hours,
      }));
      const payload: NormalizedWorkingHours = { businessHours, staffOverrides };
      await apiFetch<void>("/working-hours", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      toast.success(t("savedToast"));
      onSaved(payload);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div>
          <h2 className="text-base font-semibold">{t("businessHoursTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <WeeklyHoursGrid idPrefix="business" defaultValue={businessHours} onChange={setBusinessHours} />
      </div>

      {staff.length > 0 && (
        <div className="flex flex-col gap-3 border-t pt-4">
          <h2 className="text-base font-semibold">{t("staffOverridesTitle")}</h2>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Label htmlFor="hours-staff-select">{t("selectStaffLabel")}</Label>
              <Select
                value={selectedStaffId}
                onValueChange={(value) => setSelectedStaffId(value ?? "")}
              >
                <SelectTrigger id="hours-staff-select" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {staff.map((member) => (
                    <SelectItem key={member.id} value={member.id}>
                      {member.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <Switch
                checked={customEnabled}
                onCheckedChange={toggleCustom}
                aria-label={t("customScheduleLabel")}
                disabled={!selectedStaffId}
              />
              {t("customScheduleLabel")}
            </label>
          </div>

          {customEnabled && selectedStaffId && (
            <WeeklyHoursGrid
              key={selectedStaffId}
              idPrefix={`staff-${selectedStaffId}`}
              defaultValue={overridesMap[selectedStaffId] ?? businessHours}
              onChange={(hours) =>
                setOverridesMap((prev) => ({ ...prev, [selectedStaffId]: hours }))
              }
            />
          )}
        </div>
      )}

      <Button onClick={handleSave} disabled={submitting} className="self-start">
        {t("save")}
      </Button>
    </div>
  );
}
