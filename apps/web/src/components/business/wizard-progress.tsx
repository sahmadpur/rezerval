"use client";

import { Check } from "lucide-react";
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

/**
 * Numbered step progress (§4.12), speaking the same visual language as the
 * booking wizard's: current = solid cobalt circle, done = tinted cobalt
 * with a check, upcoming = muted. Labels collapse to the active one on
 * small screens; the step headings (CardTitle) remain the test anchors.
 */
export function WizardProgress({ currentStep }: WizardProgressProps) {
  const t = useTranslations("business.register");
  const currentIndex = WIZARD_STEP_KEYS.indexOf(currentStep);

  return (
    <nav aria-label={t("stepIndicator", { current: currentIndex + 1, total: WIZARD_STEP_KEYS.length })}>
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {WIZARD_STEP_KEYS.map((key, index) => {
          const done = index < currentIndex;
          const active = index === currentIndex;
          return (
            <li
              key={key}
              aria-current={active ? "step" : undefined}
              className="flex items-center gap-2"
            >
              <span
                className={cn(
                  "tnum flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium",
                  active && "bg-primary text-primary-foreground",
                  done && "bg-primary/15 text-primary",
                  !active && !done && "bg-muted text-muted-foreground",
                )}
              >
                {done ? <Check className="size-3" aria-hidden /> : index + 1}
              </span>
              <span
                className={cn(
                  "text-xs font-medium",
                  active ? "text-foreground" : "text-muted-foreground",
                  !active && "hidden sm:inline",
                )}
              >
                {t(`steps.${key}`)}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
