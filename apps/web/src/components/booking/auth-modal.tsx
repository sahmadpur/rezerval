"use client";

import type { LoginPasswordRequest, SessionUser } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { LoginAdminOtpStep } from "@/components/auth/login-admin-otp-step";
import { LoginOtpTab } from "@/components/auth/login-otp-tab";
import { LoginPasswordTab } from "@/components/auth/login-password-tab";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, apiFetch } from "@/lib/api";

type Tab = "password" | "otp";
type Mode = { kind: "tabs" } | { kind: "adminOtp"; email: string };

interface LoginResponse {
  user?: SessionUser;
  requiresOtp?: true;
}

export interface AuthModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once a session cookie has been issued (password, OTP, or admin-OTP login). */
  onAuthenticated: () => void;
}

/**
 * Inline sign-in modal for the booking confirm step (Task 3.4): the same
 * password/OTP tabs `LoginForm` uses, but success calls `onAuthenticated`
 * instead of `router.push("/dashboard")` -- the booking wizard resumes in
 * place rather than navigating away. Google sign-in is a full-page redirect
 * (see `GoogleLoginButton`) that the API always lands on `/dashboard` /
 * `/auth/complete-profile` with no return-to support, so it can't resume
 * in-place; the wizard's `sessionStorage`-backed selection is what lets a
 * customer who comes back to this booking page pick up where they left off.
 *
 * Follows `ChangePlanDialog`'s convention: the `Dialog`/`DialogContent`
 * shell always stays mounted, but the stateful body only mounts while
 * `open` is true -- so every re-open gets a fresh password/OTP form with no
 * explicit reset effect.
 */
export function AuthModal({ open, onOpenChange, onAuthenticated }: AuthModalProps) {
  const t = useTranslations("public.authModal");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {open && <AuthModalBody onAuthenticated={onAuthenticated} />}
      </DialogContent>
    </Dialog>
  );
}

function AuthModalBody({ onAuthenticated }: { onAuthenticated: () => void }) {
  const tLogin = useTranslations("auth.login");
  const tCommon = useTranslations("common");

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
      onAuthenticated();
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
      onAuthenticated();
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
        body: JSON.stringify({ email: otpEmail, code: data.code, rememberMe: data.rememberMe }),
      });
      onAuthenticated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {error && <p className="text-sm text-destructive">{error}</p>}

      {mode.kind === "adminOtp" ? (
        <LoginAdminOtpStep email={mode.email} onSubmit={handleAdminOtpSubmit} submitting={submitting} />
      ) : (
        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
          <TabsList className="mb-4 grid w-full grid-cols-2">
            <TabsTrigger value="password">{tLogin("tabPassword")}</TabsTrigger>
            <TabsTrigger value="otp">{tLogin("tabOtp")}</TabsTrigger>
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
    </>
  );
}
