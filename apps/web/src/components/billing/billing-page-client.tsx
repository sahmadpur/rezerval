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

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-2xl font-medium tracking-tight">{t("pageTitle")}</h1>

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
