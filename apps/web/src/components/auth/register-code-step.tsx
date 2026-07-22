"use client";

import { registerVerifySchema, type RegisterVerifyRequest } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface RegisterCodeStepProps {
  email: string;
  onSubmit: (data: RegisterVerifyRequest) => void | Promise<void>;
  onResend?: () => void | Promise<void>;
  submitting?: boolean;
}

export function RegisterCodeStep({
  email,
  onSubmit,
  onResend,
  submitting = false,
}: RegisterCodeStepProps) {
  const t = useTranslations("auth.register");
  const tCommon = useTranslations("common");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterVerifyRequest>({
    resolver: zodResolver(registerVerifySchema),
    defaultValues: { email, code: "" },
  });
  const busy = submitting || isSubmitting;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-code">{t("codeLabel")}</Label>
        <Input
          id="register-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder={t("codePlaceholder")}
          className="font-mono tracking-[0.25em]"
          aria-invalid={!!errors.code}
          {...register("code")}
        />
        {errors.code && <p className="text-sm text-destructive">{tCommon("invalidCode")}</p>}
      </div>
      <Button type="submit" disabled={busy} className="h-10 w-full">
        {t("verifyCode")}
      </Button>
      {onResend && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => onResend()}
          className="h-9 w-full"
        >
          {t("resendCode")}
        </Button>
      )}
    </form>
  );
}
