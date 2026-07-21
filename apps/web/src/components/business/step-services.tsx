"use client";

import { serviceSchema, type ServiceInput } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// `uid` is a client-only, stable identity for each service row (generated
// once when the row is added) so other steps — namely staff, which links to
// services by reference — can survive the user reordering/removing rows
// here. It never reaches the API: `stripServiceUid` (in the wizard) drops it
// before building the `POST /businesses` payload.
const serviceRowSchema = serviceSchema.extend({ uid: z.string() });

const servicesStepSchema = z.object({
  services: z.array(serviceRowSchema),
});

// `serviceSchema`'s `bufferMin` has a `.default()`, making it optional on
// the input side (what the resolver's generic expects) but required on the
// output side. Use `z.input` for the form's field types and normalize to
// the fully-required shape after submit.
type ServicesFormInput = z.input<typeof servicesStepSchema>;
export type ServiceRow = ServiceInput & { uid: string };
export interface ServicesStepValues {
  services: ServiceRow[];
}

export interface StepServicesProps {
  defaultValues?: Partial<ServicesStepValues>;
  onNext: (data: ServicesStepValues) => void | Promise<void>;
  onBack: () => void;
}

function randomUid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `svc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function emptyServiceRow(): ServiceRow {
  return {
    uid: randomUid(),
    nameAz: "",
    nameRu: "",
    nameEn: "",
    durationMin: 30,
    priceAzn: 0,
    bufferMin: 0,
  };
}

export function StepServices({ defaultValues, onNext, onBack }: StepServicesProps) {
  const t = useTranslations("business.register.services");
  const tWizard = useTranslations("business.register");
  const [minServicesError, setMinServicesError] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ServicesFormInput>({
    resolver: zodResolver(servicesStepSchema),
    defaultValues: {
      services: defaultValues?.services?.length ? defaultValues.services : [],
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: "services" });

  const submit = handleSubmit((data) => {
    if (data.services.length === 0) {
      setMinServicesError(true);
      return;
    }
    setMinServicesError(false);
    const services: ServiceRow[] = data.services.map((service) => ({
      uid: service.uid,
      nameAz: service.nameAz,
      nameRu: service.nameRu,
      nameEn: service.nameEn,
      durationMin: service.durationMin,
      priceAzn: service.priceAzn,
      bufferMin: service.bufferMin ?? 0,
    }));
    onNext({ services });
  });

  function toggleExpanded(index: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {fields.length === 0 && <p className="text-sm text-muted-foreground">{t("noServices")}</p>}

      {fields.map((field, index) => {
        const rowErrors = errors.services?.[index];
        const isExpanded = expanded.has(index);
        return (
          <div key={field.id} className="flex flex-col gap-3 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{t("serviceLabel", { index: index + 1 })}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => remove(index)}
                aria-label={t("removeService")}
              >
                {t("removeService")}
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`service-${index}-nameAz`}>{t("nameAzLabel")}</Label>
              <Input
                id={`service-${index}-nameAz`}
                placeholder={t("nameAzPlaceholder")}
                aria-invalid={!!rowErrors?.nameAz}
                {...register(`services.${index}.nameAz`)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`service-${index}-durationMin`}>{t("durationLabel")}</Label>
                <Input
                  id={`service-${index}-durationMin`}
                  type="number"
                  min={5}
                  max={480}
                  step={5}
                  aria-invalid={!!rowErrors?.durationMin}
                  {...register(`services.${index}.durationMin`, { valueAsNumber: true })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`service-${index}-priceAzn`}>{t("priceLabel")}</Label>
                <Input
                  id={`service-${index}-priceAzn`}
                  type="number"
                  min={0}
                  step={0.01}
                  aria-invalid={!!rowErrors?.priceAzn}
                  {...register(`services.${index}.priceAzn`, { valueAsNumber: true })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`service-${index}-bufferMin`}>{t("bufferLabel")}</Label>
                <Input
                  id={`service-${index}-bufferMin`}
                  type="number"
                  min={0}
                  max={120}
                  step={5}
                  aria-invalid={!!rowErrors?.bufferMin}
                  {...register(`services.${index}.bufferMin`, { valueAsNumber: true })}
                />
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => toggleExpanded(index)}
            >
              {isExpanded ? t("hideOtherLanguages") : t("showOtherLanguages")}
            </Button>

            {isExpanded && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`service-${index}-nameRu`}>{t("nameRuLabel")}</Label>
                  <Input id={`service-${index}-nameRu`} {...register(`services.${index}.nameRu`)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`service-${index}-nameEn`}>{t("nameEnLabel")}</Label>
                  <Input id={`service-${index}-nameEn`} {...register(`services.${index}.nameEn`)} />
                </div>
              </div>
            )}
          </div>
        );
      })}

      <Button type="button" variant="outline" onClick={() => append(emptyServiceRow())}>
        {t("addService")}
      </Button>

      {minServicesError && <p className="text-sm text-destructive">{t("minServicesError")}</p>}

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
