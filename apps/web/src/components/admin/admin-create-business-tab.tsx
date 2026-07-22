"use client";

import {
  businessCategorySchema,
  emailSchema,
  legalFormSchema,
  planSchema,
  voenSchema,
} from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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

// Mirrors `apps/api/src/admin/admin-billing.schemas.ts#createAdminBusinessSchema`
// exactly, built from the same shared primitives -- kept local since that
// schema lives in `apps/api` (a separate app, not `@rezerval/shared`).
const createBusinessSchema = z.object({
  ownerEmail: emailSchema,
  publicName: z.string().min(1),
  legalName: z.string().min(1),
  voen: voenSchema,
  category: businessCategorySchema,
  legalForm: legalFormSchema,
  plan: planSchema,
  withTrial: z.boolean(),
  isTestAccount: z.boolean(),
});

type CreateBusinessValues = z.infer<typeof createBusinessSchema>;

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
const PLANS = ["STANDARD", "PREMIUM"] as const;

export function AdminCreateBusinessTab() {
  const t = useTranslations("admin.billing.createBusiness");
  const tBusinessLegal = useTranslations("business.register.businessLegal");
  const tPlan = useTranslations("business.register.policiesPlan");
  const tCommon = useTranslations("common");

  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateBusinessValues>({
    resolver: zodResolver(createBusinessSchema),
    defaultValues: {
      ownerEmail: "",
      publicName: "",
      legalName: "",
      voen: "",
      category: "OTHER",
      legalForm: "MMC",
      plan: "STANDARD",
      withTrial: true,
      isTestAccount: false,
    },
  });

  const submit = handleSubmit(async (data) => {
    setSubmitting(true);
    try {
      await apiFetch<{ businessId: string }>("/admin/businesses", {
        method: "POST",
        body: JSON.stringify(data),
      });
      toast.success(t("successToast"));
      reset();
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        toast.error(t("conflictError"));
      } else {
        toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
      }
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-business-ownerEmail">{t("ownerEmailLabel")}</Label>
            <Input
              id="create-business-ownerEmail"
              type="email"
              aria-invalid={!!errors.ownerEmail}
              {...register("ownerEmail")}
            />
            {errors.ownerEmail && (
              <p className="text-sm text-destructive">{tCommon("invalidEmail")}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-business-publicName">{t("publicNameLabel")}</Label>
              <Input
                id="create-business-publicName"
                aria-invalid={!!errors.publicName}
                {...register("publicName")}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-business-legalName">{t("legalNameLabel")}</Label>
              <Input
                id="create-business-legalName"
                aria-invalid={!!errors.legalName}
                {...register("legalName")}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-business-voen">{t("voenLabel")}</Label>
            <Input
              id="create-business-voen"
              inputMode="numeric"
              maxLength={10}
              aria-invalid={!!errors.voen}
              {...register("voen")}
            />
            {errors.voen && (
              <p className="text-sm text-destructive">{tBusinessLegal("voenError")}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-business-category">{t("categoryLabel")}</Label>
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="create-business-category" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {tBusinessLegal(`category${value.charAt(0)}${value.slice(1).toLowerCase()}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="create-business-legalForm">{t("legalFormLabel")}</Label>
              <Controller
                control={control}
                name="legalForm"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="create-business-legalForm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LEGAL_FORMS.map((value) => (
                        <SelectItem key={value} value={value}>
                          {tBusinessLegal(
                            `legalForm${value === "FIZIKI_SHEXS" ? "FizikiShexs" : value === "MMC" ? "Mmc" : "Other"}`,
                          )}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-business-plan">{t("planLabel")}</Label>
            <Controller
              control={control}
              name="plan"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="create-business-plan" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PLANS.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value === "STANDARD" ? tPlan("planStandardName") : tPlan("planPremiumName")}
                        {" — "}
                        {value === "STANDARD" ? tPlan("planStandardPrice") : tPlan("planPremiumPrice")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <Controller
            control={control}
            name="withTrial"
            render={({ field }) => (
              <label className="flex items-center gap-2">
                <Switch
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
                <span className="text-sm">{t("withTrialLabel")}</span>
              </label>
            )}
          />

          <Controller
            control={control}
            name="isTestAccount"
            render={({ field }) => (
              <label className="flex items-center gap-2">
                <Switch
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
                <span className="text-sm">{t("isTestAccountLabel")}</span>
              </label>
            )}
          />

          <Button type="submit" disabled={submitting} className="self-start">
            {t("submit")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
