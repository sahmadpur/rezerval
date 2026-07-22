"use client";

import type { AppLocale } from "@/i18n/routing";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { pickLocalized } from "@/lib/locale-fallback";
import type { BusinessDirectoryItem } from "@/lib/public-types";

export interface BusinessCardProps {
  business: BusinessDirectoryItem;
  locale: AppLocale;
  categoryLabel: string;
}

/** One directory search result. Always ACTIVE (the API only ever lists
 * ACTIVE businesses -- see `businessesService.listPublic`), so there's no
 * "temporarily unavailable" state to show here (that only applies once a
 * customer opens a specific business's page). Whole card is one link;
 * hover lifts it with shadow-md + a cobalt ring (§4.3). */
export function BusinessCard({ business, locale, categoryLabel }: BusinessCardProps) {
  const description = pickLocalized(
    { az: business.descriptionAz ?? "", ru: business.descriptionRu, en: business.descriptionEn },
    locale,
  );

  return (
    <Link
      href={`/b/${business.slug}`}
      className="group block h-full rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="h-full transition-[box-shadow] duration-150 group-hover:shadow-md group-hover:ring-primary/40">
        <CardContent className="flex h-full flex-col gap-1.5">
          <span className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            {categoryLabel}
          </span>
          <p className="font-heading text-base font-semibold tracking-tight">
            {business.publicName}
          </p>
          <p className="text-sm text-muted-foreground">
            {business.city}, {business.street}
          </p>
          {description && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{description}</p>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
