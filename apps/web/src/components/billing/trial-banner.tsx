"use client";

import type { SubscriptionDto } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

export interface TrialBannerProps {
  subscription: SubscriptionDto;
  /**
   * When provided, GRACE/LOCKED variants render a CTA link to this href
   * (e.g. the dashboard passes `/business/billing`). Omit it when the
   * banner is already mounted on the billing page itself.
   */
  billingHref?: string;
}

/**
 * Reusable subscription-status banner: renders nothing for `ACTIVE` (the
 * happy path), an informational trial countdown for `TRIAL`, a yellow
 * warning for `GRACE`, and a prominent red lockout notice for `LOCKED`.
 * Mounted on both `/business/billing` (no `billingHref` -- already there)
 * and the business dashboard section (`billingHref="/business/billing"`).
 */
export function TrialBanner({ subscription, billingHref }: TrialBannerProps) {
  const t = useTranslations("billing.trialBanner");

  if (subscription.status === "TRIAL") {
    const { freeMonthsLeft, firstPaymentDate, firstPaymentAmount } = subscription;
    // Populated only while the trial hasn't technically elapsed yet (see
    // the DTO's doc comment) -- nothing useful to render otherwise.
    if (freeMonthsLeft === null || firstPaymentDate === null || firstPaymentAmount === null) {
      return null;
    }
    return (
      <div
        role="status"
        className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100"
      >
        <p>
          {t("trial", {
            months: freeMonthsLeft,
            amount: firstPaymentAmount,
            date: firstPaymentDate,
          })}
        </p>
      </div>
    );
  }

  if (subscription.status === "GRACE") {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-3 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
      >
        <p>{t("grace")}</p>
        {billingHref && (
          <Link href={billingHref} className="font-medium underline underline-offset-2">
            {t("graceCta")}
          </Link>
        )}
      </div>
    );
  }

  if (subscription.status === "LOCKED") {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-destructive bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive"
      >
        <p>{t("locked")}</p>
        {billingHref && (
          <Link href={billingHref} className="underline underline-offset-2">
            {t("lockedCta")}
          </Link>
        )}
      </div>
    );
  }

  return null;
}
