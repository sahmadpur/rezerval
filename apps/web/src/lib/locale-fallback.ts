import type { Locale } from "@rezerval/shared";

/**
 * User-content locale fallback: az -> ru -> en (Global Constraints).
 * Mirrors `apps/api/src/businesses/businesses.service.ts#pickLocalized`,
 * needed client-side for directory list items -- unlike the business
 * profile detail endpoint, `GET /public/businesses` returns the raw
 * `descriptionAz`/`descriptionRu`/`descriptionEn` triad (no `locale` query
 * param), so the pick happens here instead of on the API.
 */
export function pickLocalized(
  fields: { az: string; ru?: string | null; en?: string | null },
  locale: Locale,
): string {
  if (locale === "ru" && fields.ru) return fields.ru;
  if (locale === "en" && fields.en) return fields.en;
  return fields.az;
}
