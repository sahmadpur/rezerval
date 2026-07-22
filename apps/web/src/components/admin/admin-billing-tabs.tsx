"use client";

import { useTranslations } from "next-intl";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { AdminCreateBusinessTab } from "./admin-create-business-tab";
import { AdminInvoicesTab } from "./admin-invoices-tab";
import { AdminSubscriptionToolsTab } from "./admin-subscription-tools-tab";
import type { AdminInvoiceListResponse } from "./types";

export interface AdminBillingTabsProps {
  initialInvoices: AdminInvoiceListResponse;
}

export function AdminBillingTabs({ initialInvoices }: AdminBillingTabsProps) {
  const t = useTranslations("admin.billing");

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-2xl font-medium tracking-tight">{t("pageTitle")}</h1>

      <Tabs defaultValue="invoices">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList className="w-max sm:w-fit">
            <TabsTrigger value="invoices">{t("tabs.invoices")}</TabsTrigger>
            <TabsTrigger value="subscriptionTools">{t("tabs.subscriptionTools")}</TabsTrigger>
            <TabsTrigger value="createBusiness">{t("tabs.createBusiness")}</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="invoices" className="mt-4">
          <AdminInvoicesTab initialInvoices={initialInvoices} />
        </TabsContent>

        <TabsContent value="subscriptionTools" className="mt-4">
          <AdminSubscriptionToolsTab />
        </TabsContent>

        <TabsContent value="createBusiness" className="mt-4">
          <AdminCreateBusinessTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
