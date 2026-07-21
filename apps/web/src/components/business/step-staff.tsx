"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ServiceRow } from "@/components/business/step-services";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface StaffRow {
  name: string;
  /** References `ServiceRow.uid`, not array position — service rows can be
   * reordered/removed on the previous step, so a positional index would go
   * stale. Uids that no longer match a current service are dropped when the
   * wizard builds the final payload (see `toApiStaff` in the wizard). */
  serviceUids: string[];
}

export interface StepStaffProps {
  defaultValues?: StaffRow[];
  services: ServiceRow[];
  onNext: (data: { staff: StaffRow[] }) => void | Promise<void>;
  onBack: () => void;
}

export function StepStaff({ defaultValues, services, onNext, onBack }: StepStaffProps) {
  const t = useTranslations("business.register.staff");
  const tWizard = useTranslations("business.register");
  const [rows, setRows] = useState<StaffRow[]>(defaultValues ?? []);
  const [error, setError] = useState<string | null>(null);

  function addRow() {
    setRows((prev) => [...prev, { name: "", serviceUids: [] }]);
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  function updateName(index: number, name: string) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, name } : row)));
  }

  function toggleService(index: number, serviceUid: string, checked: boolean) {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const serviceUids = checked
          ? [...row.serviceUids, serviceUid]
          : row.serviceUids.filter((uid) => uid !== serviceUid);
        return { ...row, serviceUids };
      }),
    );
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (rows.some((row) => row.name.trim().length === 0)) {
      setError(t("nameRequiredError"));
      return;
    }
    setError(null);
    onNext({ staff: rows });
  }

  function handleSkip() {
    onNext({ staff: [] });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-3 rounded-lg border border-border p-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`staff-${index}-name`}>{t("nameLabel")}</Label>
            <Input
              id={`staff-${index}-name`}
              placeholder={t("namePlaceholder")}
              value={row.name}
              onChange={(e) => updateName(index, e.target.value)}
            />
          </div>

          {services.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <Label>{t("servicesLabel")}</Label>
              <div className="flex flex-col gap-1.5">
                {services.map((service) => (
                  <label key={service.uid} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={row.serviceUids.includes(service.uid)}
                      onCheckedChange={(checked) =>
                        toggleService(index, service.uid, checked === true)
                      }
                    />
                    {service.nameAz}
                  </label>
                ))}
              </div>
            </div>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => removeRow(index)}
          >
            {t("removeStaff")}
          </Button>
        </div>
      ))}

      <Button type="button" variant="outline" onClick={addRow}>
        {t("addStaff")}
      </Button>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="mt-2 flex gap-3">
        <Button type="button" variant="outline" onClick={onBack} className="h-10 flex-1">
          {tWizard("back")}
        </Button>
        <Button type="button" variant="secondary" onClick={handleSkip} className="h-10 flex-1">
          {t("skip")}
        </Button>
        <Button type="submit" className="h-10 flex-1">
          {tWizard("next")}
        </Button>
      </div>
    </form>
  );
}
