"use client";

import type { BusinessRegistrationRequest } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export interface StepReviewProps {
  data: BusinessRegistrationRequest;
  submitting: boolean;
  errorMessage: string | null;
  onEditStep: (step: "businessLegal" | "services" | "workingHours" | "staff" | "policiesPlan") => void;
  onBack: () => void;
  onSubmit: () => void | Promise<void>;
}

function formatTime(min: number) {
  const hh = String(Math.floor(min / 60)).padStart(2, "0");
  const mm = String(min % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function StepReview({
  data,
  submitting,
  errorMessage,
  onEditStep,
  onBack,
  onSubmit,
}: StepReviewProps) {
  const t = useTranslations("business.register.review");
  const tLegal = useTranslations("business.register.businessLegal");
  const tWizard = useTranslations("business.register");
  const tWorkingHours = useTranslations("business.register.workingHours");
  const tPolicies = useTranslations("business.register.policiesPlan");

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-1 py-4">
          <div className="flex items-center justify-between">
            <p className="font-medium">{tLegal("title")}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => onEditStep("businessLegal")}>
              {t("editStep")}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{data.publicName}</p>
          <p className="text-sm text-muted-foreground">{data.voen}</p>
          <p className="text-sm text-muted-foreground">
            {data.city}, {data.street}
          </p>
          <p className="text-sm text-muted-foreground">{data.email}</p>
          <p className="text-sm text-muted-foreground">{data.phone}</p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-1 py-4">
          <div className="flex items-center justify-between">
            <p className="font-medium">{t("servicesCount", { count: data.services.length })}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => onEditStep("services")}>
              {t("editStep")}
            </Button>
          </div>
          {data.services.map((service, index) => (
            <p key={index} className="text-sm text-muted-foreground">
              {service.nameAz} — {service.durationMin} min — {service.priceAzn.toFixed(2)} AZN
            </p>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-1 py-4">
          <div className="flex items-center justify-between">
            <p className="font-medium">{tWizard("steps.workingHours")}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => onEditStep("workingHours")}>
              {t("editStep")}
            </Button>
          </div>
          {data.workingHours.map((wh) => (
            <p key={wh.weekday} className="text-sm text-muted-foreground">
              {tWorkingHours(`weekday${wh.weekday}`)}: {formatTime(wh.startMin)}–{formatTime(wh.endMin)}
            </p>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-1 py-4">
          <div className="flex items-center justify-between">
            <p className="font-medium">{t("staffCount", { count: data.staff?.length ?? 0 })}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => onEditStep("staff")}>
              {t("editStep")}
            </Button>
          </div>
          {!data.staff?.length && <p className="text-sm text-muted-foreground">{t("noStaff")}</p>}
          {data.staff?.map((member, index) => {
            const memberServiceNames = member.serviceIndexes
              .map((serviceIndex) => data.services[serviceIndex]?.nameAz)
              .filter((name): name is string => Boolean(name));
            return (
              <div key={index} className="text-sm text-muted-foreground">
                <p className="text-foreground">{member.name}</p>
                <p>
                  {memberServiceNames.length > 0
                    ? memberServiceNames.join(", ")
                    : t("noServicesAssigned")}
                </p>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-1 py-4">
          <div className="flex items-center justify-between">
            <p className="font-medium">{tPolicies("title")}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => onEditStep("policiesPlan")}>
              {t("editStep")}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("planLine", {
              plan:
                data.plan === "STANDARD" ? tPolicies("planStandardName") : tPolicies("planPremiumName"),
              price:
                data.plan === "STANDARD"
                  ? tPolicies("planStandardPrice")
                  : tPolicies("planPremiumPrice"),
            })}
          </p>
        </CardContent>
      </Card>

      {errorMessage && <p className="text-sm text-destructive">{errorMessage}</p>}

      <div className="mt-2 flex gap-3">
        <Button type="button" variant="outline" onClick={onBack} className="h-10 flex-1">
          {tWizard("back")}
        </Button>
        <Button type="button" disabled={submitting} onClick={onSubmit} className="h-10 flex-1">
          {t("submit")}
        </Button>
      </div>
    </div>
  );
}
