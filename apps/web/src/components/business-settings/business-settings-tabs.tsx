"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { normalizeWorkingHours } from "./adapter";
import { HoursTab } from "./hours-tab";
import { PoliciesTab } from "./policies-tab";
import { ProfileTab } from "./profile-tab";
import { ServicesTab } from "./services-tab";
import { StaffTab } from "./staff-tab";
import type { BusinessOwnerDto } from "./types";

export interface BusinessSettingsTabsProps {
  initialBusiness: BusinessOwnerDto;
}

export function BusinessSettingsTabs({ initialBusiness }: BusinessSettingsTabsProps) {
  const t = useTranslations("businessSettings");

  const [business, setBusiness] = useState<BusinessOwnerDto>(initialBusiness);
  const [workingHours, setWorkingHours] = useState(() =>
    normalizeWorkingHours(initialBusiness.workingHours),
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-2xl font-medium tracking-tight">{t("title")}</h1>

      <Tabs defaultValue="profile">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <TabsList className="w-max sm:w-fit">
            <TabsTrigger value="profile">{t("tabs.profile")}</TabsTrigger>
            <TabsTrigger value="services">{t("tabs.services")}</TabsTrigger>
            <TabsTrigger value="staff">{t("tabs.staff")}</TabsTrigger>
            <TabsTrigger value="hours">{t("tabs.hours")}</TabsTrigger>
            <TabsTrigger value="policies">{t("tabs.policies")}</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="profile" className="mt-4">
          <ProfileTab
            business={business}
            onSaved={(patch) => setBusiness((current) => ({ ...current, ...patch }))}
          />
        </TabsContent>

        <TabsContent value="services" className="mt-4">
          <ServicesTab
            services={business.services}
            onServicesChange={(services) => setBusiness((current) => ({ ...current, services }))}
          />
        </TabsContent>

        <TabsContent value="staff" className="mt-4">
          <StaffTab
            staff={business.staff}
            services={business.services}
            onStaffChange={(staff) => setBusiness((current) => ({ ...current, staff }))}
          />
        </TabsContent>

        <TabsContent value="hours" className="mt-4">
          <HoursTab workingHours={workingHours} staff={business.staff} onSaved={setWorkingHours} />
        </TabsContent>

        <TabsContent value="policies" className="mt-4">
          <PoliciesTab
            business={business}
            onSaved={(patch) => setBusiness((current) => ({ ...current, ...patch }))}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
