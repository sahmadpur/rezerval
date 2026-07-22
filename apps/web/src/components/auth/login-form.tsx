"use client";

import type { LoginPasswordRequest, SessionUser } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { LoginAdminOtpStep } from "@/components/auth/login-admin-otp-step";
import { LoginOtpTab } from "@/components/auth/login-otp-tab";
import { LoginPasswordTab } from "@/components/auth/login-password-tab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link, useRouter } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";

type Tab = "password" | "otp";
type Mode = { kind: "tabs" } | { kind: "adminOtp"; email: string };

interface LoginResponse {
  user?: SessionUser;
  requiresOtp?: true;
}

export function LoginForm() {
  const t = useTranslations("auth.login");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [tab, setTab] = useState<Tab>("password");
  const [mode, setMode] = useState<Mode>({ kind: "tabs" });
  const [otpPhase, setOtpPhase] = useState<"email" | "code">("email");
  const [otpEmail, setOtpEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePasswordSubmit(data: LoginPasswordRequest) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<LoginResponse>("/auth/login", {
        method: "POST",
        body: JSON.stringify(data),
      });
      if (res.requiresOtp) {
        setMode({ kind: "adminOtp", email: data.email });
        return;
      }
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAdminOtpSubmit(data: { code: string }) {
    if (mode.kind !== "adminOtp") return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<{ user: SessionUser }>("/auth/login/admin-otp", {
        method: "POST",
        body: JSON.stringify({ email: mode.email, code: data.code }),
      });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOtpRequestCode(data: { email: string }) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<void>("/auth/login/otp/start", {
        method: "POST",
        body: JSON.stringify(data),
      });
      setOtpEmail(data.email);
      setOtpPhase("code");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOtpVerifyCode(data: { code: string; rememberMe?: boolean }) {
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<{ user: SessionUser }>("/auth/login/otp/complete", {
        method: "POST",
        body: JSON.stringify({
          email: otpEmail,
          code: data.code,
          rememberMe: data.rememberMe,
        }),
      });
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-8">
      <div className="space-y-1.5">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </div>
      <div>
        {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
        {mode.kind === "adminOtp" ? (
          <LoginAdminOtpStep
            email={mode.email}
            onSubmit={handleAdminOtpSubmit}
            submitting={submitting}
          />
        ) : (
          <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
            <TabsList className="mb-4 grid w-full grid-cols-2">
              <TabsTrigger value="password">{t("tabPassword")}</TabsTrigger>
              <TabsTrigger value="otp">{t("tabOtp")}</TabsTrigger>
            </TabsList>
            <TabsContent value="password">
              <LoginPasswordTab onSubmit={handlePasswordSubmit} submitting={submitting} />
            </TabsContent>
            <TabsContent value="otp">
              <LoginOtpTab
                phase={otpPhase}
                email={otpEmail}
                onRequestCode={handleOtpRequestCode}
                onVerifyCode={handleOtpVerifyCode}
                submitting={submitting}
              />
            </TabsContent>
          </Tabs>
        )}
      </div>
      <p className="text-center text-sm text-muted-foreground">
        {t("noAccount")}{" "}
        <Link href="/register" className="font-medium text-foreground hover:underline">
          {t("registerLink")}
        </Link>
      </p>
    </div>
  );
}
