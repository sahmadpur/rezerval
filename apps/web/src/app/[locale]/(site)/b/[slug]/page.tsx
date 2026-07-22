import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { ApiError, apiFetchServer } from "@/lib/api";
import { formatAzn, formatTimeHHmm, toBakuDateString } from "@/lib/format";
import {
  isNotAcceptingSlotsResponse,
  type BusinessProfile,
  type SlotsResponse,
} from "@/lib/public-types";
import { cn } from "@/lib/utils";

function categoryLabel(
  t: Awaited<ReturnType<typeof getTranslations>>,
  category: string,
): string {
  return t(`category${category.charAt(0)}${category.slice(1).toLowerCase()}`);
}

async function getBusinessProfile(slug: string, locale: string): Promise<BusinessProfile | null> {
  try {
    return await apiFetchServer<BusinessProfile>(
      `/public/businesses/${slug}?locale=${locale}`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * "Next available" signature line (§3): earliest open slot *today* for the
 * first service, via the existing public slots endpoint -- one extra fetch,
 * no new API. Omitted (never faked) when there's no service, nothing free
 * today, or the lookup fails for any reason.
 */
async function getNextAvailableToday(
  slug: string,
  business: BusinessProfile,
): Promise<string | null> {
  const firstService = business.services[0];
  if (!firstService || !business.acceptingBookings) return null;
  try {
    const params = new URLSearchParams({
      serviceId: firstService.id,
      date: toBakuDateString(new Date()),
    });
    const res = await apiFetchServer<SlotsResponse>(
      `/public/businesses/${slug}/slots?${params.toString()}`,
    );
    if (isNotAcceptingSlotsResponse(res) || res.length === 0) return null;
    return res.reduce((min, s) => (s.startsAtIso < min ? s.startsAtIso : min), res[0].startsAtIso);
  } catch {
    return null;
  }
}

export default async function BusinessPage({
  params,
}: {
  params: Promise<{ locale: AppLocale; slug: string }>;
}) {
  const { locale, slug } = await params;
  const business = await getBusinessProfile(slug, locale);

  if (!business) {
    notFound();
  }

  const [t, tDirectory, nextAvailableIso] = await Promise.all([
    getTranslations("public.businessPage"),
    getTranslations("public.directory"),
    getNextAvailableToday(slug, business),
  ]);

  const bookable = business.acceptingBookings && business.services.length > 0;
  const hasSidePanel = !!business.description || business.staff.length > 0;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 pb-24 lg:pb-8">
      {/* Header block: name in the display face, category chip + city line,
       * "next available" saffron signature when cheaply known (§4.4). */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div className="flex flex-col gap-2">
          <span className="w-fit rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            {categoryLabel(tDirectory, business.category)}
          </span>
          <h1 className="font-heading text-[2rem] leading-tight font-semibold tracking-tight">
            {business.publicName}
          </h1>
          <p className="text-sm text-muted-foreground">
            {business.city}, {business.street}
          </p>
          {nextAvailableIso && (
            <p className="flex items-center gap-2 text-sm">
              <span
                className="size-1.5 shrink-0 animate-saffron-pulse rounded-full bg-saffron"
                aria-hidden
              />
              <span className="text-muted-foreground">{t("nextAvailable")}</span>
              <span className="font-heading tnum font-medium">
                {formatTimeHHmm(nextAvailableIso)}
              </span>
              <span className="text-muted-foreground">{t("today")}</span>
            </p>
          )}
        </div>
        {bookable && (
          <Link
            href={`/b/${slug}/book`}
            className={cn(buttonVariants({ size: "lg" }), "hidden lg:inline-flex")}
          >
            {t("bookCta")}
          </Link>
        )}
      </div>

      {!business.acceptingBookings && (
        <Card className="ring-destructive/40">
          <CardContent className="text-sm text-destructive">{t("notAcceptingBanner")}</CardContent>
        </Card>
      )}

      <div
        className={cn(
          "grid gap-8",
          hasSidePanel && "lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start",
        )}
      >
        {/* Services as bookable rows: name + duration left, price (tnum) +
         * cobalt Book right, hairline separators, hover row tint. */}
        <section id="services" className="flex flex-col gap-3">
          <h2 className="font-heading text-lg font-semibold tracking-tight">
            {t("servicesTitle")}
          </h2>
          {business.services.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("noServices")}</p>
          )}
          {business.services.length > 0 && (
            <div className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
              {business.services.map((service) => (
                <div
                  key={service.id}
                  className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    <p className="font-heading font-medium">{service.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {t("durationValue", { minutes: service.durationMin })}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-4">
                    <span className="tnum text-sm font-medium">{formatAzn(service.priceAzn)}</span>
                    {business.acceptingBookings && (
                      <Link
                        href={`/b/${slug}/book?serviceId=${service.id}`}
                        className={buttonVariants({ size: "sm" })}
                      >
                        {t("bookCta")}
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* About/team side panel (stacks under services on mobile). The
         * public profile API exposes no working hours, so there's no hours
         * table to render here -- omitted rather than faked. */}
        {hasSidePanel && (
          <aside className="flex flex-col gap-5 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            {business.description && <p className="text-sm">{business.description}</p>}
            {business.staff.length > 0 && (
              <div className="flex flex-col gap-2">
                <h2 className="font-heading text-sm font-semibold tracking-tight">
                  {t("staffTitle")}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {business.staff.map((member) => (
                    <span
                      key={member.id}
                      className="rounded-full bg-muted px-3 py-1 text-sm text-muted-foreground"
                    >
                      {member.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Sticky mobile Book CTA (§4.4): straight into the booking wizard. */}
      {bookable && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-4 backdrop-blur supports-backdrop-filter:bg-background/80 lg:hidden">
          <Link
            href={`/b/${slug}/book`}
            className={cn(buttonVariants({ size: "lg" }), "w-full")}
          >
            {t("bookCta")}
          </Link>
        </div>
      )}
    </div>
  );
}
