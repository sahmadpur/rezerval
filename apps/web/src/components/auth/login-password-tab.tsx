"use client";

import { loginPasswordSchema, type LoginPasswordRequest } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";

import { GoogleLoginButton } from "@/components/auth/google-login-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";

export interface LoginPasswordTabProps {
  defaultEmail?: string;
  onSubmit: (data: LoginPasswordRequest) => void | Promise<void>;
  submitting?: boolean;
}

export function LoginPasswordTab({
  defaultEmail = "",
  onSubmit,
  submitting = false,
}: LoginPasswordTabProps) {
  const t = useTranslations("auth.login");
  const tCommon = useTranslations("common");
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginPasswordRequest>({
    resolver: zodResolver(loginPasswordSchema),
    defaultValues: { email: defaultEmail, password: "", rememberMe: false },
  });
  const busy = submitting || isSubmitting;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-email">{t("emailLabel")}</Label>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          placeholder={t("emailPlaceholder")}
          aria-invalid={!!errors.email}
          {...register("email")}
        />
        {errors.email && <p className="text-sm text-destructive">{tCommon("invalidEmail")}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="login-password">{t("passwordLabel")}</Label>
          <Link href="/reset-password" className="text-sm text-muted-foreground hover:underline">
            {t("forgotPassword")}
          </Link>
        </div>
        <Input
          id="login-password"
          type="password"
          autoComplete="current-password"
          placeholder={t("passwordPlaceholder")}
          aria-invalid={!!errors.password}
          {...register("password")}
        />
      </div>

      <Controller
        control={control}
        name="rememberMe"
        render={({ field }) => (
          <div className="flex items-center gap-2">
            <Checkbox
              id="login-rememberMe"
              checked={!!field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            <Label htmlFor="login-rememberMe" className="font-normal">
              {t("rememberMe")}
            </Label>
          </div>
        )}
      />

      <Button type="submit" disabled={busy} className="h-10 w-full">
        {t("submit")}
      </Button>

      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        {t("orDivider")}
        <span className="h-px flex-1 bg-border" />
      </div>

      <GoogleLoginButton />
    </form>
  );
}
