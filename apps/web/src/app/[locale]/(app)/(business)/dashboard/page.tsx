import type { SubscriptionDto } from "@rezerval/shared";
import { CalendarDays, CreditCard, Settings } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { TrialBanner } from "@/components/billing/trial-banner";
import { isCancelled, normalizeBookings } from "@/components/calendar/adapter";
import { addBakuDays, bakuDateKey, bakuMidnightUtc, todayBakuDateKey } from "@/components/calendar/time";
import type { CalendarBooking } from "@/components/calendar/types";
import { TodayTimeline } from "@/components/dashboard/today-timeline";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link, redirect } from "@/i18n/navigation";
import { apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

/**
 * Best-effort subscription lookup for the dashboard's trial/grace/locked
 * banner: any failure (no business yet, 401/403, network hiccup) just
 * means "don't show a banner" -- this is a supplementary widget, not a
 * gate, so it never throws.
 */
async function getSubscriptionSafe(): Promise<SubscriptionDto | null> {
  try {
    return await apiFetchServer<SubscriptionDto>("/billing/subscription");
  } catch {
    return null;
  }
}

/** Best-effort `GET /businesses/mine` slice for the share-your-page CTA. */
async function getBusinessSlugSafe(): Promise<string | null> {
  try {
    const business = await apiFetchServer<{ slug?: string }>("/businesses/mine");
    return typeof business.slug === "string" && business.slug ? business.slug : null;
  } catch {
    return null;
  }
}

/**
 * Best-effort owner bookings for the stat row + today timeline: the next 7
 * Baku days starting at today's midnight. Same "supplementary, never
 * throws" contract as the subscription lookup.
 */
async function getWeekBookingsSafe(): Promise<CalendarBooking[] | null> {
  const todayKey = todayBakuDateKey();
  const from = bakuMidnightUtc(todayKey);
  const to = bakuMidnightUtc(addBakuDays(todayKey, 7));
  const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  try {
    const raw = await apiFetchServer<unknown>(`/business/bookings?${params.toString()}`);
    return normalizeBookings(raw);
  } catch {
    return null;
  }
}

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  const { user } = session;
  const t = await getTranslations("dashboard");
  const tNav = await getTranslations("nav");
  const isBusinessOwner = user.roles.includes("BUSINESS_OWNER");
  const isAdmin = user.roles.includes("ADMIN");

  const [subscription, bookings, businessSlug] = isBusinessOwner
    ? await Promise.all([getSubscriptionSafe(), getWeekBookingsSafe(), getBusinessSlugSafe()])
    : [null, null, null];

  // Stat row (§4.8): only real data from the owner-bookings feed. Cancelled
  // bookings never count; "upcoming" means starts from now on.
  const todayKey = todayBakuDateKey();
  const active = (bookings ?? []).filter((b) => !isCancelled(b.status));
  const todaysBookings = active
    .filter((b) => bakuDateKey(new Date(b.startsAtIso)) === todayKey)
    .sort((a, b) => a.startsAtIso.localeCompare(b.startsAtIso));
  const nowIso = new Date().toISOString();
  const upcomingWeekCount = active.filter((b) => b.startsAtIso >= nowIso).length;
  const pendingCount = active.filter((b) => b.status === "PENDING").length;

  const stats = [
    { key: "today", value: todaysBookings.length },
    { key: "upcomingWeek", value: upcomingWeekCount },
    { key: "pending", value: pendingCount },
  ] as const;

  const quickLinks = [
    { href: "/business/calendar", icon: CalendarDays, label: tNav("calendar"), description: t("quickLinks.calendar") },
    { href: "/business/settings", icon: Settings, label: tNav("settings"), description: t("quickLinks.settings") },
    { href: "/business/billing", icon: CreditCard, label: tNav("billing"), description: t("quickLinks.billing") },
  ] as const;

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        {/* The shell topbar already displays this title — keep the h1 for
            a11y/e2e but visually lead with the welcome line. */}
        <h1 className="sr-only">{t("title")}</h1>
        <p className="font-heading text-lg font-medium">{t("welcome", { name: user.fullName })}</p>
      </div>

      {!user.profileComplete && (
        <Card className="border-primary/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <p className="text-sm">{t("completeProfileBanner")}</p>
            <Link
              href="/complete-profile"
              className="text-sm font-medium text-primary hover:underline"
            >
              {t("completeProfileCta")}
            </Link>
          </CardContent>
        </Card>
      )}

      {subscription && <TrialBanner subscription={subscription} billingHref="/business/billing" />}

      {isBusinessOwner && bookings !== null && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {stats.map(({ key, value }) => (
              <Card key={key} className="gap-1 py-4">
                <CardContent className="flex flex-col gap-1 px-4">
                  <span className="tnum font-heading text-[1.75rem] leading-none font-semibold tracking-tight">
                    {value}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {t(`stats.${key}`)}
                  </span>
                </CardContent>
              </Card>
            ))}
          </div>

          <TodayTimeline bookings={todaysBookings} businessSlug={businessSlug} />
        </>
      )}

      {isBusinessOwner && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {quickLinks.map(({ href, icon: Icon, label, description }) => (
            <Link
              key={href}
              href={href}
              className="group flex items-start gap-3 rounded-lg border bg-card p-4 shadow-xs transition-shadow hover:shadow-md hover:ring-1 hover:ring-primary/40"
            >
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {!isBusinessOwner && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t("customerSection.title")}</CardTitle>
              <CardDescription>{t("customerSection.description")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-4">
              <Link href="/appointments" className="text-sm font-medium text-primary hover:underline">
                {t("customerSection.appointmentsCta")}
              </Link>
              <Link href="/profile" className="text-sm font-medium text-primary hover:underline">
                {t("customerSection.profileCta")}
              </Link>
            </CardContent>
          </Card>

          {isAdmin && (
            <Card>
              <CardHeader>
                <CardTitle>{t("adminSection.title")}</CardTitle>
                <CardDescription>{t("adminSection.description")}</CardDescription>
              </CardHeader>
              <CardContent>
                <Link href="/admin/billing" className="text-sm font-medium text-primary hover:underline">
                  {t("adminSection.billingCta")}
                </Link>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
