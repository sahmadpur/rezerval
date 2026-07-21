"use client";

import { serviceSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// `serviceSchema.bufferMin` carries a `.default(0)`, which makes zod's
// *input* type optional while the *output* type stays required — a mismatch
// `zodResolver`'s generics don't reconcile automatically. Re-declaring the
// field without `.default()` keeps the same validation range but collapses
// input/output back to a single required `number`, matching a real HTML
// form where the field always has a value once the default is applied in
// `defaultValues` below.
const serviceFormSchema = serviceSchema.extend({
  bufferMin: z.number().int().min(0).max(120),
});

export type ServiceFormValues = z.infer<typeof serviceFormSchema>;

export interface ServiceFormProps {
  defaultValues?: Partial<ServiceFormValues>;
  onSubmit: (data: ServiceFormValues) => void | Promise<void>;
  onCancel?: () => void;
  submitting?: boolean;
  idPrefix?: string;
}

/**
 * Add/edit form for a single service. `nameAz` is required; `nameRu`/`nameEn`
 * are optional and may be submitted empty — translators can fill them in
 * later. Validation reuses `serviceSchema` from `@rezerval/shared` so the
 * client-side rules never drift from the API contract.
 */
export function ServiceForm({
  defaultValues,
  onSubmit,
  onCancel,
  submitting = false,
  idPrefix = "service",
}: ServiceFormProps) {
  const t = useTranslations("businessSettings.services.form");
  const tCommon = useTranslations("common");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ServiceFormValues>({
    resolver: zodResolver(serviceFormSchema),
    defaultValues: {
      nameAz: "",
      nameRu: "",
      nameEn: "",
      durationMin: 30,
      priceAzn: 0,
      bufferMin: 0,
      ...defaultValues,
    },
  });

  const busy = submitting || isSubmitting;

  const submit = handleSubmit(async (data) => {
    await onSubmit(data);
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-nameAz`}>{t("nameAzLabel")}</Label>
        <Input
          id={`${idPrefix}-nameAz`}
          aria-invalid={!!errors.nameAz}
          {...register("nameAz")}
        />
        {errors.nameAz && (
          <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-nameRu`}>{t("nameRuLabel")}</Label>
        <Input id={`${idPrefix}-nameRu`} {...register("nameRu")} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-nameEn`}>{t("nameEnLabel")}</Label>
        <Input id={`${idPrefix}-nameEn`} {...register("nameEn")} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-durationMin`}>{t("durationLabel")}</Label>
          <Input
            id={`${idPrefix}-durationMin`}
            type="number"
            inputMode="numeric"
            min={5}
            max={480}
            aria-invalid={!!errors.durationMin}
            {...register("durationMin", { valueAsNumber: true })}
          />
          {errors.durationMin && (
            <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-priceAzn`}>{t("priceLabel")}</Label>
          <Input
            id={`${idPrefix}-priceAzn`}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            aria-invalid={!!errors.priceAzn}
            {...register("priceAzn", { valueAsNumber: true })}
          />
          {errors.priceAzn && (
            <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-bufferMin`}>{t("bufferLabel")}</Label>
          <Input
            id={`${idPrefix}-bufferMin`}
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            aria-invalid={!!errors.bufferMin}
            {...register("bufferMin", { valueAsNumber: true })}
          />
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            {t("cancel")}
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
