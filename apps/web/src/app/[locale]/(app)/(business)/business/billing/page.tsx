import type { InvoiceDto, SubscriptionDto } from "@rezerval/shared";

import { BillingPageClient } from "@/components/billing/billing-page-client";
import { redirect } from "@/i18n/navigation";
import { ApiError, apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

export default async function BusinessBillingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  let subscription: SubscriptionDto;
  let invoices: InvoiceDto[];
  try {
    [subscription, invoices] = await Promise.all([
      apiFetchServer<SubscriptionDto>("/billing/subscription"),
      apiFetchServer<InvoiceDto[]>("/billing/invoices"),
    ]);
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      return redirect({ href: "/dashboard", locale });
    }
    throw error;
  }

  return <BillingPageClient initialSubscription={subscription} initialInvoices={invoices} />;
}
