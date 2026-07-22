"use client";

import type { Locale } from "@rezerval/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { AppointmentCard } from "@/components/appointments/appointment-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, apiFetch } from "@/lib/api";

import { adaptBookings } from "./adapter";
import type { DisplayBooking } from "./types";

export interface AppointmentsTabsProps {
  initialUpcoming: DisplayBooking[];
}

type Scope = "upcoming" | "past";

/**
 * Upcoming/Past tabs over the customer's bookings. `upcoming` is fetched
 * server-side (see `page.tsx`) and passed in as `initialUpcoming`; `past` is
 * fetched lazily on first visit to that tab, matching the rest of the app's
 * SSR-first-then-client-fetch convention (e.g. `AdminInvoicesTab`).
 *
 * Cancelling a booking optimistically removes it from the currently-shown
 * list (with rollback on failure, handled by the card itself re-adding
 * nothing -- see below) rather than eagerly re-fetching both scopes.
 */
export function AppointmentsTabs({ initialUpcoming }: AppointmentsTabsProps) {
  const t = useTranslations("appointments");
  const tCommon = useTranslations("common");
  const locale = useLocale() as Locale;

  const [upcoming, setUpcoming] = useState(initialUpcoming);
  const [past, setPast] = useState<DisplayBooking[] | null>(null);
  const [pastLoading, setPastLoading] = useState(false);
  const [pastError, setPastError] = useState(false);
  const [tab, setTab] = useState<Scope>("upcoming");

  function loadPast() {
    if (past !== null || pastLoading) return;
    setPastLoading(true);
    setPastError(false);
    apiFetch<unknown>("/bookings/mine?scope=past")
      .then((res) => setPast(adaptBookings(res, locale)))
      .catch((err) => {
        setPastError(true);
        if (!(err instanceof ApiError)) throw err;
      })
      .finally(() => setPastLoading(false));
  }

  function handleTabChange(next: string | null) {
    if (!next) return;
    setTab(next as Scope);
    if (next === "past") loadPast();
  }

  /**
   * Optimistic move: remove from `upcoming` immediately (the card itself
   * already confirmed success before calling this), and drop the cached
   * `past` list so it re-fetches next time that tab is opened -- simpler
   * and safer than reconstructing the row's "past" shape client-side.
   */
  function handleCancelled(bookingId: string) {
    setUpcoming((current) => current.filter((b) => b.id !== bookingId));
    setPast(null);
  }

  function handleRescheduled(updated: DisplayBooking) {
    setUpcoming((current) => {
      const withoutOld = current.filter((b) => b.id !== updated.id);
      return [...withoutOld, updated].sort(
        (a, b) => new Date(a.startsAtIso).getTime() - new Date(b.startsAtIso).getTime(),
      );
    });
    setPast(null);
  }

  return (
    <Tabs value={tab} onValueChange={handleTabChange}>
      <TabsList>
        <TabsTrigger value="upcoming">{t("tabUpcoming")}</TabsTrigger>
        <TabsTrigger value="past">{t("tabPast")}</TabsTrigger>
      </TabsList>

      <TabsContent value="upcoming" className="flex flex-col gap-4 pt-4">
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("emptyUpcoming")}</p>
        ) : (
          upcoming.map((booking) => (
            <AppointmentCard
              key={booking.id}
              booking={booking}
              onCancelled={handleCancelled}
              onRescheduled={handleRescheduled}
            />
          ))
        )}
      </TabsContent>

      <TabsContent value="past" className="flex flex-col gap-4 pt-4">
        {pastLoading && <p className="text-sm text-muted-foreground">{tCommon("loading")}</p>}
        {pastError && <p className="text-sm text-destructive">{t("loadError")}</p>}
        {!pastLoading && !pastError && past && past.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("emptyPast")}</p>
        )}
        {past?.map((booking) => (
          <AppointmentCard
            key={booking.id}
            booking={booking}
            onCancelled={handleCancelled}
            onRescheduled={handleRescheduled}
          />
        ))}
      </TabsContent>
    </Tabs>
  );
}
