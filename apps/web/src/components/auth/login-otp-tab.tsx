"use client";

import { emailSchema, otpCodeSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const otpEmailSchema = z.object({ email: emailSchema });
type OtpEmailValues = z.infer<typeof otpEmailSchema>;

const otpCodeFormSchema = z.object({
  code: otpCodeSchema,
  rememberMe: z.boolean().optional(),
});
type OtpCodeValues = z.infer<typeof otpCodeFormSchema>;

export interface LoginOtpTabProps {
  phase: "email" | "code";
  email: string;
  onRequestCode: (data: OtpEmailValues) => void | Promise<void>;
  onVerifyCode: (data: OtpCodeValues) => void | Promise<void>;
  submitting?: boolean;
}

/**
 * The "sign in with an email code" tab. Two phases: request a code, then
 * enter it. Kept as a single component (rather than two step components)
 * since it shares the tab's outer form chrome with the password tab.
 */
export function LoginOtpTab({
  phase,
  email,
  onRequestCode,
  onVerifyCode,
  submitting = false,
}: LoginOtpTabProps) {
  const t = useTranslations("auth.login");
  const tCommon = useTranslations("common");

  const emailForm = useForm<OtpEmailValues>({
    resolver: zodResolver(otpEmailSchema),
    defaultValues: { email },
  });

  const codeForm = useForm<OtpCodeValues>({
    resolver: zodResolver(otpCodeFormSchema),
    defaultValues: { code: "", rememberMe: false },
  });

  const busy = submitting || emailForm.formState.isSubmitting || codeForm.formState.isSubmitting;

  if (phase === "email") {
    return (
      <form
        onSubmit={emailForm.handleSubmit(onRequestCode)}
        noValidate
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="login-otp-email">{t("emailLabel")}</Label>
          <Input
            id="login-otp-email"
            type="email"
            autoComplete="email"
            placeholder={t("emailPlaceholder")}
            aria-invalid={!!emailForm.formState.errors.email}
            {...emailForm.register("email")}
          />
          {emailForm.formState.errors.email && (
            <p className="text-sm text-destructive">{tCommon("invalidEmail")}</p>
          )}
        </div>
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {t("sendOtp")}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={codeForm.handleSubmit(onVerifyCode)} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("otpSentDescription", { email })}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-otp-code">{t("codeLabel")}</Label>
        <Input
          id="login-otp-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          className="font-mono tracking-[0.25em]"
          aria-invalid={!!codeForm.formState.errors.code}
          {...codeForm.register("code")}
        />
        {codeForm.formState.errors.code && (
          <p className="text-sm text-destructive">{tCommon("invalidCode")}</p>
        )}
      </div>
      <Controller
        control={codeForm.control}
        name="rememberMe"
        render={({ field }) => (
          <div className="flex items-center gap-2">
            <Checkbox
              id="login-otp-rememberMe"
              checked={!!field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            <Label htmlFor="login-otp-rememberMe" className="font-normal">
              {t("rememberMe")}
            </Label>
          </div>
        )}
      />
      <Button type="submit" disabled={busy} className="h-10 w-full">
        {t("verifyOtp")}
      </Button>
    </form>
  );
}
