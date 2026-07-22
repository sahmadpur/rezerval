"use client";

import { businessRegistrationSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import type { z } from "zod";

import { PhoneInput } from "@/components/auth/phone-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const businessLegalStepSchema = businessRegistrationSchema.pick({
  publicName: true,
  legalName: true,
  voen: true,
  legalForm: true,
  category: true,
  contactFullName: true,
  phone: true,
  email: true,
  city: true,
  street: true,
});

export type BusinessLegalStepValues = z.infer<typeof businessLegalStepSchema>;

export interface StepBusinessLegalProps {
  defaultValues?: Partial<BusinessLegalStepValues>;
  onNext: (data: BusinessLegalStepValues) => void | Promise<void>;
}

const LEGAL_FORMS = ["FIZIKI_SHEXS", "MMC", "OTHER"] as const;
const CATEGORIES = [
  "BARBER",
  "DOCTOR",
  "PSYCHOLOGIST",
  "DENTIST",
  "TUTOR",
  "COACH",
  "BEAUTY",
  "OTHER",
] as const;

export function StepBusinessLegal({ defaultValues, onNext }: StepBusinessLegalProps) {
  const t = useTranslations("business.register.businessLegal");
  const tWizard = useTranslations("business.register");

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<BusinessLegalStepValues>({
    resolver: zodResolver(businessLegalStepSchema),
    defaultValues: {
      publicName: "",
      legalName: "",
      voen: "",
      legalForm: "MMC",
      category: "OTHER",
      contactFullName: "",
      phone: "+994",
      email: "",
      city: "",
      street: "",
      ...defaultValues,
    },
  });

  const submit = handleSubmit((data) => onNext(data));

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-publicName">{t("publicNameLabel")}</Label>
        <Input
          id="business-publicName"
          placeholder={t("publicNamePlaceholder")}
          aria-invalid={!!errors.publicName}
          {...register("publicName")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-legalName">{t("legalNameLabel")}</Label>
        <Input
          id="business-legalName"
          placeholder={t("legalNamePlaceholder")}
          aria-invalid={!!errors.legalName}
          {...register("legalName")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-voen">{t("voenLabel")}</Label>
        <Input
          id="business-voen"
          inputMode="numeric"
          maxLength={10}
          placeholder={t("voenPlaceholder")}
          aria-invalid={!!errors.voen}
          {...register("voen")}
        />
        {errors.voen && <p className="text-sm text-destructive">{t("voenError")}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-legalForm">{t("legalFormLabel")}</Label>
        <Controller
          control={control}
          name="legalForm"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="business-legalForm" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEGAL_FORMS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(
                      `legalForm${value === "FIZIKI_SHEXS" ? "FizikiShexs" : value === "MMC" ? "Mmc" : "Other"}`,
                    )}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-category">{t("categoryLabel")}</Label>
        <Controller
          control={control}
          name="category"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="business-category" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`category${value.charAt(0)}${value.slice(1).toLowerCase()}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-contactFullName">{t("contactFullNameLabel")}</Label>
        <Input
          id="business-contactFullName"
          autoComplete="name"
          aria-invalid={!!errors.contactFullName}
          {...register("contactFullName")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-phone">{t("phoneLabel")}</Label>
        <Controller
          control={control}
          name="phone"
          render={({ field }) => (
            <PhoneInput
              id="business-phone"
              placeholder={t("phonePlaceholder")}
              aria-invalid={!!errors.phone}
              value={field.value}
              onValueChange={field.onChange}
            />
          )}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-email">{t("emailLabel")}</Label>
        <Input
          id="business-email"
          type="email"
          autoComplete="email"
          placeholder={t("emailPlaceholder")}
          aria-invalid={!!errors.email}
          {...register("email")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-city">{t("cityLabel")}</Label>
        <Input
          id="business-city"
          placeholder={t("cityPlaceholder")}
          aria-invalid={!!errors.city}
          {...register("city")}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="business-street">{t("streetLabel")}</Label>
        <Input
          id="business-street"
          placeholder={t("streetPlaceholder")}
          aria-invalid={!!errors.street}
          {...register("street")}
        />
      </div>

      <Button type="submit" disabled={isSubmitting} className="mt-2 h-10 w-full">
        {tWizard("next")}
      </Button>
    </form>
  );
}
