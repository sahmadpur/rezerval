import { AdminBillingTabs } from "@/components/admin/admin-billing-tabs";
import { AdminNav } from "@/components/admin/admin-nav";
import type { AdminInvoiceListResponse } from "@/components/admin/types";
import { redirect } from "@/i18n/navigation";
import { ApiError, apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

export default async function AdminBillingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }
  if (!session.user.roles.includes("ADMIN")) {
    return redirect({ href: "/dashboard", locale });
  }

  let initialInvoices: AdminInvoiceListResponse;
  try {
    initialInvoices = await apiFetchServer<AdminInvoiceListResponse>(
      "/admin/invoices?page=1",
    );
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      return redirect({ href: "/dashboard", locale });
    }
    throw error;
  }

  return (
    <>
      <div className="mx-auto w-full max-w-4xl px-4 pt-6">
        <AdminNav active="/admin/billing" />
      </div>
      <AdminBillingTabs initialInvoices={initialInvoices} />
    </>
  );
}
