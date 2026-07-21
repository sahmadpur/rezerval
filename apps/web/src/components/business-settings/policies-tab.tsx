"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, apiFetch } from "@/lib/api";

import { PoliciesForm, type PoliciesFormValues } from "./policies-form";
import type { BusinessOwnerDto, PoliciesPatch } from "./types";

export interface PoliciesTabProps {
  business: BusinessOwnerDto;
  onSaved: (patch: PoliciesPatch) => void;
}

export function PoliciesTab({ business, onSaved }: PoliciesTabProps) {
  const t = useTranslations("businessSettings.policies");
  const tCommon = useTranslations("common");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(data: PoliciesFormValues) {
    setSubmitting(true);
    try {
      await apiFetch<void>("/businesses/mine", {
        method: "PATCH",
        body: JSON.stringify(data),
      });
      toast.success(t("savedToast"));
      onSaved(data);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <PoliciesForm
          defaultValues={{
            cancellationPolicyHours: business.cancellationPolicyHours,
            autoConfirmBookings: business.autoConfirmBookings,
            requireCustomerFin: business.requireCustomerFin,
          }}
          onSubmit={handleSubmit}
          submitting={submitting}
        />
      </CardContent>
    </Card>
  );
}
