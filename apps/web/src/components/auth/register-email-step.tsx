"use client";

import { registerStartSchema, type RegisterStartRequest } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface RegisterEmailStepProps {
  defaultEmail?: string;
  onSubmit: (data: RegisterStartRequest) => void | Promise<void>;
  submitting?: boolean;
}

export function RegisterEmailStep({
  defaultEmail = "",
  onSubmit,
  submitting = false,
}: RegisterEmailStepProps) {
  const t = useTranslations("auth.register");
  const tCommon = useTranslations("common");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterStartRequest>({
    resolver: zodResolver(registerStartSchema),
    defaultValues: { email: defaultEmail },
  });
  const busy = submitting || isSubmitting;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="register-email">{t("emailLabel")}</Label>
        <Input
          id="register-email"
          type="email"
          autoComplete="email"
          placeholder={t("emailPlaceholder")}
          aria-invalid={!!errors.email}
          {...register("email")}
        />
        {errors.email && <p className="text-sm text-destructive">{tCommon("invalidEmail")}</p>}
      </div>
      <Button type="submit" disabled={busy} className="h-10 w-full">
        {t("sendCode")}
      </Button>
    </form>
  );
}
