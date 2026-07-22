import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { BookingWizard } from "@/components/booking/booking-wizard";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { ApiError, apiFetchServer } from "@/lib/api";
import type { BusinessProfile } from "@/lib/public-types";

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

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: AppLocale; slug: string }>;
  searchParams: Promise<{ serviceId?: string }>;
}) {
  const { locale, slug } = await params;
  const { serviceId } = await searchParams;
  const business = await getBusinessProfile(slug, locale);

  if (!business) {
    notFound();
  }

  if (!business.acceptingBookings) {
    const t = await getTranslations("public.booking");
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
        <Card>
          <CardContent className="flex flex-col gap-3 py-6 text-center">
            <p className="text-sm text-destructive">{t("notAcceptingError")}</p>
            <Link href={`/b/${slug}`} className="text-sm font-medium text-foreground hover:underline">
              {t("backToBusinessCta")}
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <BookingWizard slug={slug} business={business} initialServiceId={serviceId} />;
}
