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

const TAB_KEYS = ["profile", "services", "staff", "hours", "policies"] as const;

/*
 * Settings switcher chrome (§4.10): a left tab rail on desktop (vertical
 * list, cobalt active text + secondary fill + 2px cobalt left rail),
 * horizontally scrolling tabs on mobile. Only the switcher changed in the
 * Caspian pass -- every tab panel component and its test contract is
 * untouched.
 */
const TRIGGER_CLASSES =
  "h-auto flex-none justify-start rounded-md px-3 py-2 text-sm font-medium text-muted-foreground " +
  "hover:bg-secondary/60 hover:text-foreground data-active:bg-secondary data-active:text-primary " +
  "lg:relative lg:w-full lg:data-active:before:absolute lg:data-active:before:top-1.5 " +
  "lg:data-active:before:bottom-1.5 lg:data-active:before:left-0 lg:data-active:before:w-0.5 " +
  "lg:data-active:before:rounded-full lg:data-active:before:bg-primary";

export function BusinessSettingsTabs({ initialBusiness }: BusinessSettingsTabsProps) {
  const t = useTranslations("businessSettings");

  const [business, setBusiness] = useState<BusinessOwnerDto>(initialBusiness);
  const [workingHours, setWorkingHours] = useState(() =>
    normalizeWorkingHours(initialBusiness.workingHours),
  );

  return (
    <div className="flex w-full flex-col gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("title")}</h1>

      <Tabs defaultValue="profile" className="gap-4 lg:data-horizontal:flex-row lg:items-start lg:gap-8">
        <div className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:w-44 lg:shrink-0 lg:overflow-visible lg:px-0">
          <TabsList className="h-auto w-max gap-1 bg-transparent p-0 lg:w-full lg:flex-col lg:items-stretch">
            {TAB_KEYS.map((key) => (
              <TabsTrigger key={key} value={key} className={TRIGGER_CLASSES}>
                {t(`tabs.${key}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <div className="min-w-0 flex-1">
          <TabsContent value="profile">
            <ProfileTab
              business={business}
              onSaved={(patch) => setBusiness((current) => ({ ...current, ...patch }))}
            />
          </TabsContent>

          <TabsContent value="services">
            <ServicesTab
              services={business.services}
              onServicesChange={(services) => setBusiness((current) => ({ ...current, services }))}
            />
          </TabsContent>

          <TabsContent value="staff">
            <StaffTab
              staff={business.staff}
              services={business.services}
              onStaffChange={(staff) => setBusiness((current) => ({ ...current, staff }))}
            />
          </TabsContent>

          <TabsContent value="hours">
            <HoursTab workingHours={workingHours} staff={business.staff} onSaved={setWorkingHours} />
          </TabsContent>

          <TabsContent value="policies">
            <PoliciesTab
              business={business}
              onSaved={(patch) => setBusiness((current) => ({ ...current, ...patch }))}
            />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
