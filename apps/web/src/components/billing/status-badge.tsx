import type { InvoiceStatus, SubscriptionStatus } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

const SUBSCRIPTION_COLORS: Record<SubscriptionStatus, string> = {
  TRIAL: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  ACTIVE: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  GRACE: "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-200",
  LOCKED: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
};

const INVOICE_COLORS: Record<InvoiceStatus, string> = {
  PAID: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200",
  FREE_PERIOD: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  UNPAID: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  OVERDUE: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  VOID: "bg-zinc-100 text-zinc-500 line-through dark:bg-zinc-800 dark:text-zinc-400",
};

export type StatusBadgeProps =
  | { kind: "subscription"; status: SubscriptionStatus }
  | { kind: "invoice"; status: InvoiceStatus };

/** Colored status pill shared by the plan card (subscription status) and the invoice table (invoice status). */
export function StatusBadge(props: StatusBadgeProps) {
  const t = useTranslations("billing.status");
  const color =
    props.kind === "subscription"
      ? SUBSCRIPTION_COLORS[props.status]
      : INVOICE_COLORS[props.status];
  const label = t(`${props.kind}.${props.status}`);

  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-medium",
        color,
      )}
    >
      {label}
    </span>
  );
}
