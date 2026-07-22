import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { ApiError, apiFetchServer } from "@/lib/api";
import { formatAzn } from "@/lib/format";
import type { BusinessProfile } from "@/lib/public-types";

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

  const t = await getTranslations("public.businessPage");
  const tDirectory = await getTranslations("public.directory");

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">{business.publicName}</h1>
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
            {categoryLabel(tDirectory, business.category)}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          {business.city}, {business.street}
        </p>
        {business.description && <p className="text-sm">{business.description}</p>}
      </div>

      {!business.acceptingBookings && (
        <Card className="border-destructive/40">
          <CardContent className="py-3 text-sm text-destructive">{t("notAcceptingBanner")}</CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-3">
        <h2 className="text-base font-medium">{t("servicesTitle")}</h2>
        {business.services.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("noServices")}</p>
        )}
        {business.services.map((service) => (
          <Card key={service.id}>
            <CardContent className="flex items-center justify-between gap-3 py-4">
              <div>
                <p className="font-medium">{service.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t("durationValue", { minutes: service.durationMin })} &middot;{" "}
                  {formatAzn(service.priceAzn)}
                </p>
              </div>
              {business.acceptingBookings && (
                <Link
                  href={`/b/${slug}/book?serviceId=${service.id}`}
                  className="text-sm font-medium text-foreground hover:underline"
                >
                  {t("bookCta")}
                </Link>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {business.staff.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-medium">{t("staffTitle")}</h2>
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

      {business.acceptingBookings && business.services.length > 0 && (
        <Link
          href={`/b/${slug}/book`}
          className="text-center text-sm font-medium text-foreground hover:underline"
        >
          {t("bookCta")}
        </Link>
      )}
    </div>
  );
}
