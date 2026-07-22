"use client";

import { localeSchema, phoneAzSchema, type Locale } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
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
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { ApiError, apiFetch } from "@/lib/api";

const NEXT_LOCALE_COOKIE = "NEXT_LOCALE";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

const profileFormSchema = z.object({
  fullName: z.string().optional(),
  phone: phoneAzSchema,
  preferredLanguage: localeSchema,
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;

export interface ProfileFormProps {
  email: string;
  defaultFullName: string;
  defaultLanguage: Locale;
}

/**
 * Reuses `POST /auth/complete-profile` (Task 1.7, Google OAuth follow-up)
 * as a general "update my profile" endpoint -- it isn't gated on
 * `profileComplete` being false, see `apps/api/src/auth/google.service.ts`.
 *
 * **API gap:** `GET /auth/me` (`SessionUser`) does not return `phone`,
 * `dateOfBirth`, or `gender` -- there is no endpoint that does, for the
 * customer-facing surface. The phone field therefore can't be pre-filled
 * and must be re-entered on every save (the API requires it on every
 * `complete-profile` call regardless); `dateOfBirth`/`gender` start blank
 * for the same reason. See task-3.6-report.md.
 */
export function ProfileForm({ email, defaultFullName, defaultLanguage }: ProfileFormProps) {
  const t = useTranslations("profile");
  const tCommon = useTranslations("common");
  const tLocales = useTranslations("locales");
  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const router = useRouter();

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      fullName: defaultFullName,
      phone: "+994",
      preferredLanguage: defaultLanguage,
      dateOfBirth: "",
      gender: "",
    },
  });

  // Named, non-`async` function declaration using `.then`/`.catch` rather
  // than `await` -- mirrors `reset-password-form.tsx`'s convention and
  // avoids a false-positive from the `react-hooks/immutability` rule, which
  // (correctly, in general) treats a `document.cookie` mutation resumed
  // after an `await` inside component code as unsafe, since the compiler
  // can't statically prove the component is still mounted by then.
  function handleFormSubmit(data: ProfileFormValues) {
    return apiFetch<unknown>("/auth/complete-profile", {
      method: "POST",
      body: JSON.stringify({
        phone: data.phone,
        preferredLanguage: data.preferredLanguage,
        fullName: data.fullName === "" ? undefined : data.fullName,
        dateOfBirth: data.dateOfBirth === "" ? undefined : data.dateOfBirth,
        gender: data.gender === "" ? undefined : data.gender,
      }),
    })
      .then(() => {
        toast.success(t("savedToast"));
        if (data.preferredLanguage !== locale) {
          document.cookie = `${NEXT_LOCALE_COOKIE}=${data.preferredLanguage}; path=/; max-age=${ONE_YEAR_SECONDS}`;
          router.replace(pathname, {
            locale: data.preferredLanguage as AppLocale,
          });
        }
      })
      .catch((err) => {
        toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
      });
  }

  const submit = handleSubmit(handleFormSubmit);

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-email">{t("emailLabel")}</Label>
          <Input id="profile-email" value={email} disabled readOnly />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-fullName">{t("fullNameLabel")}</Label>
          <Input id="profile-fullName" autoComplete="name" {...register("fullName")} />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-phone">{t("phoneLabel")}</Label>
          <Controller
            control={control}
            name="phone"
            render={({ field }) => (
              <PhoneInput
                id="profile-phone"
                aria-invalid={!!errors.phone}
                value={field.value}
                onValueChange={field.onChange}
              />
            )}
          />
          {errors.phone && <p className="text-sm text-destructive">{tCommon("invalidPhone")}</p>}
          <p className="text-xs text-muted-foreground">{t("phoneHint")}</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-preferredLanguage">{t("preferredLanguageLabel")}</Label>
          <Controller
            control={control}
            name="preferredLanguage"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="profile-preferredLanguage" className="w-full">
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
          <Label htmlFor="profile-dateOfBirth">{t("dateOfBirthLabel")}</Label>
          <Input id="profile-dateOfBirth" type="date" {...register("dateOfBirth")} />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="profile-gender">{t("genderLabel")}</Label>
          <Controller
            control={control}
            name="gender"
            render={({ field }) => (
              <Select
                value={field.value || "__unset__"}
                onValueChange={(v) => field.onChange(v === "__unset__" ? "" : v)}
              >
                <SelectTrigger id="profile-gender" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__unset__">{t("genderUnspecified")}</SelectItem>
                  <SelectItem value="male">{t("genderMale")}</SelectItem>
                  <SelectItem value="female">{t("genderFemale")}</SelectItem>
                  <SelectItem value="other">{t("genderOther")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={isSubmitting}>
          {t("save")}
        </Button>
        <Link
          href="/reset-password"
          className="text-sm font-medium text-muted-foreground hover:text-foreground hover:underline"
        >
          {t("changePasswordCta")}
        </Link>
      </div>
    </form>
  );
}
