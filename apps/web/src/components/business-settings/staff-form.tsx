"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { BusinessOwnerServiceDto } from "./types";

// No embedded validation message: the UI never reads `errors.name.message`,
// it always shows the translated `common.requiredField` string instead (see
// below), matching the pattern used by `service-form.tsx`/`policies-form.tsx`.
const staffFormSchema = z.object({
  name: z.string().min(1),
  serviceIds: z.array(z.string()),
});

export type StaffFormValues = z.infer<typeof staffFormSchema>;

export interface StaffFormProps {
  services: BusinessOwnerServiceDto[];
  defaultValues?: Partial<StaffFormValues>;
  onSubmit: (data: StaffFormValues) => void | Promise<void>;
  onCancel?: () => void;
  submitting?: boolean;
  idPrefix?: string;
}

export function StaffForm({
  services,
  defaultValues,
  onSubmit,
  onCancel,
  submitting = false,
  idPrefix = "staff",
}: StaffFormProps) {
  const t = useTranslations("businessSettings.staff.form");
  const tStaff = useTranslations("businessSettings.staff");
  const tCommon = useTranslations("common");

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<StaffFormValues>({
    resolver: zodResolver(staffFormSchema),
    defaultValues: { name: "", serviceIds: [], ...defaultValues },
  });

  const busy = submitting || isSubmitting;

  const submit = handleSubmit(async (data) => {
    await onSubmit(data);
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-name`}>{t("nameLabel")}</Label>
        <Input id={`${idPrefix}-name`} aria-invalid={!!errors.name} {...register("name")} />
        {errors.name && <p className="text-sm text-destructive">{tCommon("requiredField")}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>{tStaff("servicesLabel")}</Label>
        {services.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tStaff("noServices")}</p>
        ) : (
          <Controller
            control={control}
            name="serviceIds"
            render={({ field }) => (
              <div className="flex flex-col gap-2">
                {services.map((service) => {
                  const checked = field.value.includes(service.id);
                  return (
                    <label
                      key={service.id}
                      htmlFor={`${idPrefix}-service-${service.id}`}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Checkbox
                        id={`${idPrefix}-service-${service.id}`}
                        checked={checked}
                        onCheckedChange={(next) => {
                          field.onChange(
                            next
                              ? [...field.value, service.id]
                              : field.value.filter((id) => id !== service.id),
                          );
                        }}
                      />
                      {service.nameAz}
                    </label>
                  );
                })}
              </div>
            )}
          />
        )}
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
