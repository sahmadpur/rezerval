"use client";

import type { Plan } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";

const PLANS = ["STANDARD", "PREMIUM"] as const satisfies readonly Plan[];

export interface ChangePlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentPlan: Plan;
  /** Called after a successful `POST /billing/change-plan` with the newly-selected (pending) plan. */
  onChanged: (plan: Plan) => void;
}

/**
 * Radio-select STANDARD/PREMIUM dialog that posts `{ plan }` to
 * `POST /billing/change-plan`. That endpoint sets `pendingPlan` (applied on
 * the next billing cycle) rather than switching immediately -- it may not
 * exist yet in a given environment (lands via a parallel task), so a 404 is
 * treated as "coming soon" rather than a hard error.
 *
 * The `Dialog` shell always stays mounted (so its open/close transition can
 * animate); the stateful body only mounts while `open` is true, which gives
 * it a fresh `selected = currentPlan` on every re-open with no reset effect.
 */
export function ChangePlanDialog({
  open,
  onOpenChange,
  currentPlan,
  onChanged,
}: ChangePlanDialogProps) {
  const t = useTranslations("billing.changePlanDialog");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {open && (
          <ChangePlanDialogBody
            currentPlan={currentPlan}
            onChanged={onChanged}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface ChangePlanDialogBodyProps {
  currentPlan: Plan;
  onChanged: (plan: Plan) => void;
  onClose: () => void;
}

function ChangePlanDialogBody({ currentPlan, onChanged, onClose }: ChangePlanDialogBodyProps) {
  const t = useTranslations("billing.changePlanDialog");
  const tCommon = useTranslations("common");

  const [selected, setSelected] = useState<Plan>(currentPlan);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    setSubmitting(true);
    try {
      await apiFetch<void>("/billing/change-plan", {
        method: "POST",
        body: JSON.stringify({ plan: selected }),
      });
      toast.success(t("successToast", { plan: selected }));
      onChanged(selected);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 404) {
        toast(t("comingSoonToast"));
        onClose();
      } else {
        toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div role="radiogroup" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PLANS.map((plan) => {
          const name = plan === "STANDARD" ? t("planStandardName") : t("planPremiumName");
          const price = plan === "STANDARD" ? t("planStandardPrice") : t("planPremiumPrice");
          return (
            <label key={plan} className="cursor-pointer">
              <input
                type="radio"
                name="plan"
                value={plan}
                role="radio"
                aria-checked={selected === plan}
                checked={selected === plan}
                onChange={() => setSelected(plan)}
                className="peer sr-only"
              />
              <Card
                className={cn(
                  "cursor-pointer p-3 ring-1 ring-border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                  selected === plan && "ring-2 ring-primary",
                )}
              >
                <p className="text-sm font-medium">{name}</p>
                <p className="tnum text-sm text-muted-foreground">{price}</p>
              </Card>
            </label>
          );
        })}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={submitting}>
          {tCommon("cancel")}
        </Button>
        <Button onClick={handleSubmit} disabled={submitting}>
          {t("submit")}
        </Button>
      </DialogFooter>
    </>
  );
}
