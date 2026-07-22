import { computeDayBounds } from "@/components/calendar/adapter";
import { CalendarShell } from "@/components/calendar/calendar-shell";
import type { CalendarService, CalendarStaff } from "@/components/calendar/types";
import { redirect } from "@/i18n/navigation";
import { ApiError, apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

/**
 * Narrow slice of `GET /businesses/mine` this page needs (services/staff
 * for the walk-in dialog, `workingHours` for the grid's day bounds). Not
 * the full `BusinessOwnerDto` from `business-settings/types.ts` on
 * purpose -- that module belongs to a different owned area of the app;
 * this local shape is just the load-bearing subset, matched defensively
 * (`computeDayBounds` re-validates `workingHours` regardless of what
 * shape actually lands).
 */
interface BusinessMineForCalendar {
  services: CalendarService[];
  staff: CalendarStaff[];
  workingHours: unknown;
}

export default async function BusinessCalendarPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  let business: BusinessMineForCalendar;
  try {
    business = await apiFetchServer<BusinessMineForCalendar>("/businesses/mine");
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      return redirect({ href: "/dashboard", locale });
    }
    throw error;
  }

  const dayBounds = computeDayBounds(business.workingHours);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8">
      <CalendarShell services={business.services} staff={business.staff} dayBounds={dayBounds} />
    </div>
  );
}
