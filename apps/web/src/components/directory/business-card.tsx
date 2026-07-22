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
 * customer opens a specific business's page). */
export function BusinessCard({ business, locale, categoryLabel }: BusinessCardProps) {
  const description = pickLocalized(
    { az: business.descriptionAz ?? "", ru: business.descriptionRu, en: business.descriptionEn },
    locale,
  );

  return (
    <Link href={`/b/${business.slug}`} className="block">
      <Card className="h-full transition-colors hover:bg-muted/50">
        <CardContent className="flex flex-col gap-1.5 py-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium">{business.publicName}</p>
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {categoryLabel}
            </span>
          </div>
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
