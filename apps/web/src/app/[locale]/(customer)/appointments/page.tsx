import type { Locale } from "@rezerval/shared";
import { getTranslations } from "next-intl/server";

import { adaptBookings } from "@/components/appointments/adapter";
import { AppointmentsTabs } from "@/components/appointments/appointments-tabs";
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

  const t = await getTranslations("appointments");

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
      <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
      <AppointmentsTabs initialUpcoming={initialUpcoming} />
    </div>
  );
}
