"use client";

import { businessRegistrationSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const policiesPlanStepSchema = businessRegistrationSchema.pick({
  cancellationPolicyHours: true,
  autoConfirmBookings: true,
  requireCustomerFin: true,
  plan: true,
});

// The shared schema's `.default()` fields make them optional on the *input*
// side (what the resolver's generic expects) but required on the *output*
// side. `z.infer` resolves to the output shape, which clashes with
// `zodResolver`'s input-typed `Resolver<>`; use `z.input` for the form's
// field types and normalize to the fully-required shape after submit.
type PoliciesPlanFormInput = z.input<typeof policiesPlanStepSchema>;
export type PoliciesPlanStepValues = z.output<typeof policiesPlanStepSchema>;

export interface StepPoliciesPlanProps {
  defaultValues?: Partial<PoliciesPlanStepValues>;
  onNext: (data: PoliciesPlanStepValues) => void | Promise<void>;
  onBack: () => void;
}

export function StepPoliciesPlan({ defaultValues, onNext, onBack }: StepPoliciesPlanProps) {
  const t = useTranslations("business.register.policiesPlan");
  const tWizard = useTranslations("business.register");

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PoliciesPlanFormInput>({
    resolver: zodResolver(policiesPlanStepSchema),
    defaultValues: {
      cancellationPolicyHours: 2,
      autoConfirmBookings: true,
      requireCustomerFin: false,
      plan: "STANDARD",
      ...defaultValues,
    },
  });

  const submit = handleSubmit((data) =>
    onNext({
      cancellationPolicyHours: data.cancellationPolicyHours ?? 2,
      autoConfirmBookings: data.autoConfirmBookings ?? true,
      requireCustomerFin: data.requireCustomerFin ?? false,
      plan: data.plan,
    }),
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="policy-cancellationPolicyHours">{t("cancellationPolicyLabel")}</Label>
        <Input
          id="policy-cancellationPolicyHours"
          type="number"
          min={0}
          max={168}
          aria-invalid={!!errors.cancellationPolicyHours}
          {...register("cancellationPolicyHours", { valueAsNumber: true })}
        />
      </div>

      <Controller
        control={control}
        name="autoConfirmBookings"
        render={({ field }) => (
          <label className="flex items-center gap-2">
            <Checkbox
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            <span className="text-sm">{t("autoConfirmLabel")}</span>
          </label>
        )}
      />

      <Controller
        control={control}
        name="requireCustomerFin"
        render={({ field }) => (
          <label className="flex items-center gap-2">
            <Checkbox
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            <span className="text-sm">{t("requireFinLabel")}</span>
          </label>
        )}
      />

      <div className="flex flex-col gap-1.5">
        <Label>{t("planLabel")}</Label>
        <Controller
          control={control}
          name="plan"
          render={({ field }) => (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(
                [
                  { value: "STANDARD", name: t("planStandardName"), price: t("planStandardPrice") },
                  { value: "PREMIUM", name: t("planPremiumName"), price: t("planPremiumPrice") },
                ] as const
              ).map((plan) => (
                <label key={plan.value} className="cursor-pointer">
                  <input
                    type="radio"
                    name="plan"
                    value={plan.value}
                    checked={field.value === plan.value}
                    onChange={() => field.onChange(plan.value)}
                    className="peer sr-only"
                  />
                  <Card
                    className={cn(
                      "cursor-pointer p-4 ring-1 ring-border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background",
                      field.value === plan.value && "ring-2 ring-primary",
                    )}
                  >
                    <p className="font-heading text-base font-medium">{plan.name}</p>
                    <p className="text-sm text-muted-foreground">{plan.price}</p>
                  </Card>
                </label>
              ))}
            </div>
          )}
        />
        <p className="text-sm text-muted-foreground">{t("trialNote")}</p>
      </div>

      <div className="mt-2 flex gap-3">
        <Button type="button" variant="outline" onClick={onBack} className="h-10 flex-1">
          {tWizard("back")}
        </Button>
        <Button type="submit" disabled={isSubmitting} className="h-10 flex-1">
          {tWizard("next")}
        </Button>
      </div>
    </form>
  );
}
