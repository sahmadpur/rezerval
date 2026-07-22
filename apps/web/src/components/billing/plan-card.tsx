"use client";

import type { SubscriptionDto } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDdMmYyyy } from "@/lib/format";

import { ChangePlanDialog } from "./change-plan-dialog";
import { StatusBadge } from "./status-badge";

export interface PlanCardProps {
  subscription: SubscriptionDto;
  onSubscriptionChange: (patch: Partial<SubscriptionDto>) => void;
}

export function PlanCard({ subscription, onSubscriptionChange }: PlanCardProps) {
  const t = useTranslations("billing.planCard");
  const [dialogOpen, setDialogOpen] = useState(false);

  const price = subscription.plan === "STANDARD" ? t("priceStandard") : t("pricePremium");
  const pendingPlan =
    subscription.pendingPlan && subscription.pendingPlan !== subscription.plan
      ? subscription.pendingPlan
      : null;

  return (
    <Card className="border-primary/50 shadow-xs">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            {t("title")}
            <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {t("currentChip")}
            </span>
          </span>
          <StatusBadge kind="subscription" status={subscription.status} />
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {subscription.plan} — <span className="tnum">{price}</span>
        </p>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        {pendingPlan && (
          <p className="text-sm text-muted-foreground">
            {t("pendingPlanNote", {
              plan: pendingPlan,
              date: formatDdMmYyyy(subscription.currentPeriodEndIso),
            })}
          </p>
        )}
        <Button variant="outline" onClick={() => setDialogOpen(true)}>
          {t("changePlanCta")}
        </Button>
      </CardContent>

      <ChangePlanDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        currentPlan={subscription.plan}
        onChanged={(plan) => onSubscriptionChange({ pendingPlan: plan })}
      />
    </Card>
  );
}
