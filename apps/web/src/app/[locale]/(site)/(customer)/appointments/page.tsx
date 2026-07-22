import type { Locale } from "@rezerval/shared";

import { adaptBookings } from "@/components/appointments/adapter";
import { AppointmentsTabs } from "@/components/appointments/appointments-tabs";
import { AccountTabs } from "@/components/layout/account-tabs";
import { redirect } from "@/i18n/navigation";
import { apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

export default async function AppointmentsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  let initialUpcoming: ReturnType<typeof adaptBookings> = [];
  try {
    const raw = await apiFetchServer<unknown>("/bookings/mine?scope=upcoming");
    initialUpcoming = adaptBookings(raw, locale as Locale);
  } catch {
    // Best-effort: the client-side tabs component still renders (empty
    // upcoming list); the user can retry by reloading.
    initialUpcoming = [];
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <AccountTabs active="appointments" />
      <AppointmentsTabs initialUpcoming={initialUpcoming} />
    </div>
  );
}
