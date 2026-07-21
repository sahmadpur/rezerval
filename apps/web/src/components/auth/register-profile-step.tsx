"use client";

import { registerCompleteSchema, type RegisterCompleteRequest } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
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
import type { AppLocale } from "@/i18n/routing";

// `dateOfBirth`/`gender` are left as plain optional strings here (rather than
// reusing `registerCompleteSchema`'s stricter `.date()` check) so an
// untouched input's "" default doesn't fail validation; native
// `type="date"` inputs already guarantee ISO format when filled in, and
// empty values are stripped before submitting (see `submit` below).
const profileStepSchema = registerCompleteSchema.omit({ email: true, code: true }).extend({
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
});

type ProfileStepValues = z.infer<typeof profileStepSchema>;

export interface RegisterProfileStepProps {
  email: string;
  code: string;
  locale?: AppLocale;
  onSubmit: (data: RegisterCompleteRequest) => void | Promise<void>;
  submitting?: boolean;
}

export function RegisterProfileStep({
  email,
  code,
  locale = "az",
  onSubmit,
  submitting = false,
}: RegisterProfileStepProps) {
  const t = useTranslations("auth.register");
  const tCommon = useTranslations("common");
  const tLocales = useTranslations("locales");

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileStepValues>({
    resolver: zodResolver(profileStepSchema),
    defaultValues: {
      fullName: "",
      phone: "+994",
      password: "",
      preferredLanguage: locale,
      dateOfBirth: undefined,
      gender: undefined,
    },
  });

  const busy = submitting || isSubmitting;

  const submit = handleSubmit(async (data) => {
    await onSubmit({
      email,
      code,
      ...data,
      dateOfBirth: data.dateOfBirth === "" ? undefined : data.dateOfBirth,
      gender: data.gender === "" ? undefined : data.gender,
    });
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-fullName">{t("fullNameLabel")}</Label>
        <Input
          id="register-fullName"
          autoComplete="name"
          placeholder={t("fullNamePlaceholder")}
          aria-invalid={!!errors.fullName}
          {...register("fullName")}
        />
        {errors.fullName && (
          <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-phone">{t("phoneLabel")}</Label>
        <Controller
          control={control}
          name="phone"
          render={({ field }) => (
            <PhoneInput
              id="register-phone"
              placeholder={t("phonePlaceholder")}
              aria-invalid={!!errors.phone}
              value={field.value}
              onValueChange={field.onChange}
            />
          )}
        />
        {errors.phone && (
          <p className="text-sm text-destructive">{tCommon("invalidPhone")}</p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-password">{t("passwordLabel")}</Label>
        <Input
          id="register-password"
          type="password"
          autoComplete="new-password"
          placeholder={t("passwordPlaceholder")}
          aria-invalid={!!errors.password}
          {...register("password")}
        />
        {errors.password && (
          <p className="text-sm text-destructive">{tCommon("passwordTooShort")}</p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-preferredLanguage">{t("preferredLanguageLabel")}</Label>
        <Controller
          control={control}
          name="preferredLanguage"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="register-preferredLanguage" className="w-full">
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

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-dateOfBirth">
          {t("dateOfBirthLabel")}{" "}
          <span className="text-muted-foreground">({tCommon("optional")})</span>
        </Label>
        <Input id="register-dateOfBirth" type="date" {...register("dateOfBirth")} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-gender">
          {t("genderLabel")}{" "}
          <span className="text-muted-foreground">({tCommon("optional")})</span>
        </Label>
        <Controller
          control={control}
          name="gender"
          render={({ field }) => (
            <Select value={field.value ?? ""} onValueChange={field.onChange}>
              <SelectTrigger id="register-gender" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="male">{t("genderMale")}</SelectItem>
                <SelectItem value="female">{t("genderFemale")}</SelectItem>
                <SelectItem value="other">{t("genderOther")}</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <Button type="submit" disabled={busy} className="mt-2 h-10 w-full">
        {t("createAccount")}
      </Button>
    </form>
  );
}
