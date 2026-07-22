"use client";

import type { InvoiceDto, SubscriptionDto } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { InvoiceTable } from "./invoice-table";
import { PlanCard } from "./plan-card";
import { TrialBanner } from "./trial-banner";

export interface BillingPageClientProps {
  initialSubscription: SubscriptionDto;
  initialInvoices: InvoiceDto[];
}

export function BillingPageClient({
  initialSubscription,
  initialInvoices,
}: BillingPageClientProps) {
  const t = useTranslations("billing");
  const [subscription, setSubscription] = useState(initialSubscription);

  // Outer width/padding come from the app shell's content column
  // ((business)/layout.tsx); billing reads better in a narrower measure.
  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("pageTitle")}</h1>

      <TrialBanner subscription={subscription} />

      <PlanCard
        subscription={subscription}
        onSubscriptionChange={(patch) =>
          setSubscription((current) => ({ ...current, ...patch }))
        }
      />

      <InvoiceTable invoices={initialInvoices} />
    </div>
  );
}
