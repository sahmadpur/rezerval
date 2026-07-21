"use client";

import { emailSchema, otpCodeSchema, passwordSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";

const emailStepSchema = z.object({ email: emailSchema });
type EmailStepValues = z.infer<typeof emailStepSchema>;

const resetStepSchema = z.object({
  code: otpCodeSchema,
  newPassword: passwordSchema,
});
type ResetStepValues = z.infer<typeof resetStepSchema>;

type Step = "email" | "reset" | "success";

export function ResetPasswordForm() {
  const t = useTranslations("auth.resetPassword");
  const tCommon = useTranslations("common");

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const emailForm = useForm<EmailStepValues>({
    resolver: zodResolver(emailStepSchema),
    defaultValues: { email: "" },
  });
  const resetForm = useForm<ResetStepValues>({
    resolver: zodResolver(resetStepSchema),
    defaultValues: { code: "", newPassword: "" },
  });

  async function handleEmailSubmit(data: EmailStepValues) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<void>("/auth/password-reset/start", {
        method: "POST",
        body: JSON.stringify(data),
      });
      setEmail(data.email);
      setStep("reset");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetSubmit(data: ResetStepValues) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<void>("/auth/password-reset/complete", {
        method: "POST",
        body: JSON.stringify({ email, code: data.code, newPassword: data.newPassword }),
      });
      setStep("success");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>
            {step === "reset" ? t("stepResetDescription", { email }) : t("stepEmailDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error && <p className="mb-3 text-sm text-destructive">{error}</p>}

          {step === "email" && (
            <form
              onSubmit={emailForm.handleSubmit(handleEmailSubmit)}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reset-email">{t("emailLabel")}</Label>
                <Input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  aria-invalid={!!emailForm.formState.errors.email}
                  {...emailForm.register("email")}
                />
                {emailForm.formState.errors.email && (
                  <p className="text-sm text-destructive">{tCommon("invalidEmail")}</p>
                )}
              </div>
              <Button type="submit" disabled={submitting} className="h-10 w-full">
                {t("sendCode")}
              </Button>
            </form>
          )}

          {step === "reset" && (
            <form
              onSubmit={resetForm.handleSubmit(handleResetSubmit)}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reset-code">{t("codeLabel")}</Label>
                <Input
                  id="reset-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  aria-invalid={!!resetForm.formState.errors.code}
                  {...resetForm.register("code")}
                />
                {resetForm.formState.errors.code && (
                  <p className="text-sm text-destructive">{tCommon("invalidCode")}</p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reset-newPassword">{t("newPasswordLabel")}</Label>
                <Input
                  id="reset-newPassword"
                  type="password"
                  autoComplete="new-password"
                  aria-invalid={!!resetForm.formState.errors.newPassword}
                  {...resetForm.register("newPassword")}
                />
                {resetForm.formState.errors.newPassword && (
                  <p className="text-sm text-destructive">{tCommon("passwordTooShort")}</p>
                )}
              </div>
              <Button type="submit" disabled={submitting} className="h-10 w-full">
                {t("submit")}
              </Button>
            </form>
          )}

          {step === "success" && (
            <div className="flex flex-col gap-4">
              <p className="text-sm">{t("success")}</p>
              <Link
                href="/login"
                className="text-center text-sm font-medium text-foreground hover:underline"
              >
                {t("backToLogin")}
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
