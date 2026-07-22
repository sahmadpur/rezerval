"use client";

import type {
  RegisterCompleteRequest,
  RegisterStartRequest,
  RegisterVerifyRequest,
  SessionUser,
} from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { RegisterCodeStep } from "@/components/auth/register-code-step";
import { RegisterEmailStep } from "@/components/auth/register-email-step";
import { RegisterProfileStep } from "@/components/auth/register-profile-step";
import { Link, useRouter } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";

type Step = "email" | "code" | "profile";

export function RegisterForm() {
  const t = useTranslations("auth.register");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleEmailSubmit(data: RegisterStartRequest) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<void>("/auth/register/start", {
        method: "POST",
        body: JSON.stringify(data),
      });
      setEmail(data.email);
      setStep("code");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCodeSubmit(data: RegisterVerifyRequest) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<{ verified: true }>("/auth/register/verify", {
        method: "POST",
        body: JSON.stringify(data),
      });
      setCode(data.code);
      setStep("profile");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    try {
      await apiFetch<void>("/auth/register/start", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
    } catch {
      // Best-effort resend; the user can retry from the code step.
    }
  }

  async function handleProfileSubmit(data: RegisterCompleteRequest) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<{ user: SessionUser }>("/auth/register/complete", {
        method: "POST",
        body: JSON.stringify(data),
      });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  const title =
    step === "email"
      ? t("stepEmailTitle")
      : step === "code"
        ? t("stepCodeTitle")
        : t("stepProfileTitle");
  const description =
    step === "email"
      ? t("stepEmailDescription")
      : step === "code"
        ? t("stepCodeDescription", { email })
        : t("stepProfileDescription");

  return (
    <div className="flex w-full flex-col gap-8">
      <div className="space-y-1.5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <div>
        {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
        {step === "email" && (
          <RegisterEmailStep
            defaultEmail={email}
            onSubmit={handleEmailSubmit}
            submitting={submitting}
          />
        )}
        {step === "code" && (
          <RegisterCodeStep
            email={email}
            onSubmit={handleCodeSubmit}
            onResend={handleResend}
            submitting={submitting}
          />
        )}
        {step === "profile" && (
          <RegisterProfileStep
            email={email}
            code={code}
            onSubmit={handleProfileSubmit}
            submitting={submitting}
          />
        )}
      </div>
      <p className="text-center text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link href="/login" className="font-medium text-foreground hover:underline">
          {t("loginLink")}
        </Link>
      </p>
    </div>
  );
}
