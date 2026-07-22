"use client";

import { localeSchema, phoneAzSchema, type Locale, type SessionUser } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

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
import { useRouter } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";

const completeProfileSchema = z.object({
  phone: phoneAzSchema,
  preferredLanguage: localeSchema,
  fullName: z.string().optional(),
});

type CompleteProfileValues = z.infer<typeof completeProfileSchema>;

export interface CompleteProfileFormProps {
  defaultFullName?: string;
  defaultLanguage?: Locale;
}

export function CompleteProfileForm({
  defaultFullName = "",
  defaultLanguage = "az",
}: CompleteProfileFormProps) {
  const t = useTranslations("auth.completeProfile");
  const tCommon = useTranslations("common");
  const tLocales = useTranslations("locales");
  const router = useRouter();

  const [error, setError] = useState<string | null>(null);

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CompleteProfileValues>({
    resolver: zodResolver(completeProfileSchema),
    defaultValues: {
      phone: "+994",
      preferredLanguage: defaultLanguage,
      fullName: defaultFullName,
    },
  });

  const submit = handleSubmit(async (data) => {
    setError(null);
    try {
      await apiFetch<{ user: SessionUser }>("/auth/complete-profile", {
        method: "POST",
        body: JSON.stringify({
          ...data,
          fullName: data.fullName === "" ? undefined : data.fullName,
        }),
      });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    }
  });

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-10">
      <div>
        <h1 className="font-heading text-2xl font-medium tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="complete-profile-fullName">{t("fullNameLabel")}</Label>
          <Input id="complete-profile-fullName" autoComplete="name" {...register("fullName")} />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="complete-profile-phone">{t("phoneLabel")}</Label>
          <Controller
            control={control}
            name="phone"
            render={({ field }) => (
              <PhoneInput
                id="complete-profile-phone"
                aria-invalid={!!errors.phone}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
          {errors.phone && <p className="text-sm text-destructive">{tCommon("invalidPhone")}</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="complete-profile-preferredLanguage">
            {t("preferredLanguageLabel")}
          </Label>
          <Controller
            control={control}
            name="preferredLanguage"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="complete-profile-preferredLanguage" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="az">{tLocales("az")}</SelectItem>
                  <SelectItem value="ru">{tLocales("ru")}</SelectItem>
                  <SelectItem value="en">{tLocales("en")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <Button type="submit" disabled={isSubmitting} className="mt-2 h-10 w-full">
          {t("submit")}
        </Button>
      </form>
    </div>
  );
}
