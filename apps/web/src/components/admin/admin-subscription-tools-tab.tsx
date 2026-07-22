"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiFetch } from "@/lib/api";

/**
 * Pragmatic MVP admin UX: no subscription search/lookup UI exists yet, so
 * these are deliberately bare "paste an id, submit" forms rather than a
 * searchable picker.
 */
export function AdminSubscriptionToolsTab() {
  const t = useTranslations("admin.billing.subscriptionTools");
  const tCommon = useTranslations("common");

  const [extendId, setExtendId] = useState("");
  const [months, setMonths] = useState(1);
  const [extending, setExtending] = useState(false);

  const [discountId, setDiscountId] = useState("");
  const [percent, setPercent] = useState(0);
  const [discounting, setDiscounting] = useState(false);

  async function handleExtendTrial(event: React.FormEvent) {
    event.preventDefault();
    setExtending(true);
    try {
      await apiFetch<void>(`/admin/subscriptions/${extendId}/extend-trial`, {
        method: "POST",
        body: JSON.stringify({ months }),
      });
      toast.success(t("extendSuccessToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setExtending(false);
    }
  }

  async function handleDiscount(event: React.FormEvent) {
    event.preventDefault();
    setDiscounting(true);
    try {
      await apiFetch<void>(`/admin/subscriptions/${discountId}/discount`, {
        method: "POST",
        body: JSON.stringify({ percent }),
      });
      toast.success(t("discountSuccessToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setDiscounting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("extendTrialTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleExtendTrial} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="extend-subscriptionId">{t("subscriptionIdLabel")}</Label>
              <Input
                id="extend-subscriptionId"
                value={extendId}
                onChange={(e) => setExtendId(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="extend-months">{t("monthsLabel")}</Label>
              <Input
                id="extend-months"
                type="number"
                min={1}
                max={12}
                value={months}
                onChange={(e) => setMonths(Number(e.target.value))}
                required
              />
            </div>
            <Button type="submit" disabled={extending} className="self-start">
              {t("extendSubmit")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("discountTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleDiscount} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-subscriptionId">{t("subscriptionIdLabel")}</Label>
              <Input
                id="discount-subscriptionId"
                value={discountId}
                onChange={(e) => setDiscountId(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-percent">{t("percentLabel")}</Label>
              <Input
                id="discount-percent"
                type="number"
                min={0}
                max={100}
                value={percent}
                onChange={(e) => setPercent(Number(e.target.value))}
                required
              />
            </div>
            <Button type="submit" disabled={discounting} className="self-start">
              {t("discountSubmit")}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
