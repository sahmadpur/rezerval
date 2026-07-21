"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

import type { PoliciesPatch } from "./types";

const policiesFormSchema = z.object({
  cancellationPolicyHours: z.number().int().min(0).max(168),
  autoConfirmBookings: z.boolean(),
  requireCustomerFin: z.boolean(),
});

export type PoliciesFormValues = PoliciesPatch;

export interface PoliciesFormProps {
  defaultValues: PoliciesFormValues;
  /**
   * Always receives the full allowed policy set (all three fields), not a
   * partial diff — the form is small enough that submitting everything on
   * every save is simpler and avoids partial-update bugs.
   */
  onSubmit: (data: PoliciesFormValues) => void | Promise<void>;
  submitting?: boolean;
}

export function PoliciesForm({ defaultValues, onSubmit, submitting = false }: PoliciesFormProps) {
  const t = useTranslations("businessSettings.policies");

  const {
    control,
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<PoliciesFormValues>({
    resolver: zodResolver(policiesFormSchema),
    defaultValues,
  });

  const busy = submitting || isSubmitting;

  const submit = handleSubmit(async (data) => {
    await onSubmit(data);
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="policies-cancellationPolicyHours">{t("cancellationHoursLabel")}</Label>
        <Input
          id="policies-cancellationPolicyHours"
          type="number"
          inputMode="numeric"
          min={0}
          max={168}
          className="max-w-32"
          {...register("cancellationPolicyHours", { valueAsNumber: true })}
        />
      </div>

      <Controller
        control={control}
        name="autoConfirmBookings"
        render={({ field }) => (
          <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="policies-autoConfirmBookings">{t("autoConfirmLabel")}</Label>
              <p className="text-sm text-muted-foreground">{t("autoConfirmDescription")}</p>
            </div>
            <Switch
              id="policies-autoConfirmBookings"
              aria-label={t("autoConfirmLabel")}
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          </div>
        )}
      />

      <Controller
        control={control}
        name="requireCustomerFin"
        render={({ field }) => (
          <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="policies-requireCustomerFin">{t("requireFinLabel")}</Label>
              <p className="text-sm text-muted-foreground">{t("requireFinDescription")}</p>
            </div>
            <Switch
              id="policies-requireCustomerFin"
              aria-label={t("requireFinLabel")}
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          </div>
        )}
      />

      <Button type="submit" disabled={busy} className="self-start">
        {t("save")}
      </Button>
    </form>
  );
}
