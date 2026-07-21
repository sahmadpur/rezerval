"use client";

import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

export const WIZARD_STEP_KEYS = [
  "businessLegal",
  "services",
  "workingHours",
  "staff",
  "policiesPlan",
  "review",
] as const;

export type WizardStepKey = (typeof WIZARD_STEP_KEYS)[number];

export interface WizardProgressProps {
  currentStep: WizardStepKey;
}

export function WizardProgress({ currentStep }: WizardProgressProps) {
  const t = useTranslations("business.register");
  const currentIndex = WIZARD_STEP_KEYS.indexOf(currentStep);

  return (
    <nav aria-label={t("stepIndicator", { current: currentIndex + 1, total: WIZARD_STEP_KEYS.length })}>
      <ol className="flex gap-2 overflow-x-auto pb-1">
        {WIZARD_STEP_KEYS.map((key, index) => (
          <li
            key={key}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs whitespace-nowrap",
              index === currentIndex && "border-primary bg-primary/10 font-medium text-foreground",
              index < currentIndex && "text-muted-foreground",
              index > currentIndex && "text-muted-foreground/60",
            )}
            aria-current={index === currentIndex ? "step" : undefined}
          >
            <span>{index + 1}.</span>
            <span>{t(`steps.${key}`)}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
