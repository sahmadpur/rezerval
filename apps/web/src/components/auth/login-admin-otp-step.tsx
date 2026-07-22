"use client";

import { otpCodeSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const adminOtpSchema = z.object({ code: otpCodeSchema });
type AdminOtpValues = z.infer<typeof adminOtpSchema>;

export interface LoginAdminOtpStepProps {
  email: string;
  onSubmit: (data: AdminOtpValues) => void | Promise<void>;
  submitting?: boolean;
}

/** Second factor for admin accounts, shown after a password login returns `requiresOtp: true`. */
export function LoginAdminOtpStep({ email, onSubmit, submitting = false }: LoginAdminOtpStepProps) {
  const t = useTranslations("auth.login");
  const tCommon = useTranslations("common");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AdminOtpValues>({
    resolver: zodResolver(adminOtpSchema),
    defaultValues: { code: "" },
  });
  const busy = submitting || isSubmitting;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <div>
        <h2 className="font-heading text-base font-medium">{t("adminOtpTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("adminOtpDescription", { email })}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-admin-otp-code">{t("codeLabel")}</Label>
        <Input
          id="login-admin-otp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="font-mono tracking-[0.25em]"
          aria-invalid={!!errors.code}
          {...register("code")}
        />
        {errors.code && <p className="text-sm text-destructive">{tCommon("invalidCode")}</p>}
      </div>
      <Button type="submit" disabled={busy} className="h-10 w-full">
        {t("adminOtpSubmit")}
      </Button>
    </form>
  );
}
