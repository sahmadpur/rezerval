import type { InvoiceStatus, SubscriptionStatus } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

const SUBSCRIPTION_COLORS: Record<SubscriptionStatus, string> = {
  TRIAL: "bg-status-completed/15 text-status-completed",
  ACTIVE: "bg-status-confirmed/15 text-status-confirmed",
  GRACE: "bg-status-pending/15 text-status-pending",
  LOCKED: "bg-destructive/15 text-destructive",
};

const INVOICE_COLORS: Record<InvoiceStatus, string> = {
  PAID: "bg-status-confirmed/15 text-status-confirmed",
  FREE_PERIOD: "bg-status-completed/15 text-status-completed",
  UNPAID: "bg-muted text-muted-foreground",
  OVERDUE: "bg-destructive/15 text-destructive",
  VOID: "bg-muted text-muted-foreground line-through",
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
