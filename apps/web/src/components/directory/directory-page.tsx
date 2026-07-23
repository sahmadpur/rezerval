"use client";

import type { BusinessCategory } from "@rezerval/shared";
import { SearchIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { BusinessCard } from "@/components/directory/business-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AppLocale } from "@/i18n/routing";
import { apiFetch } from "@/lib/api";
import type { BusinessDirectoryItem } from "@/lib/public-types";

const CATEGORIES = [
  "BARBER",
  "DOCTOR",
  "PSYCHOLOGIST",
  "DENTIST",
  "TUTOR",
  "COACH",
  "BEAUTY",
  "OTHER",
] as const satisfies readonly BusinessCategory[];

/** Mirrors `apps/api`'s `DIRECTORY_PAGE_SIZE` (see
 * `businesses.service.ts#listPublic`) -- used only to guess whether a
 * "load more" page might exist (the endpoint returns a plain array, no
 * `total` count), not to duplicate server-side pagination logic. */
const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

/** §5 orchestrated hero reveal: headline → search → rail, 300ms stagger.
 * `fill-mode-backwards` keeps each block hidden until its delay elapses;
 * reduced motion zeroes both duration and delay globally (globals.css). */
const REVEAL = "animate-in fade-in slide-in-from-bottom-3 duration-500 fill-mode-backwards";

function categoryLabel(
  t: ReturnType<typeof useTranslations>,
  category: BusinessCategory,
): string {
  return t(`category${category.charAt(0)}${category.slice(1).toLowerCase()}`);
}

export interface DirectoryPageProps {
  /** Real, platform-wide open-slot count for today (§3 signature, hero
   * variant) -- `null` when unavailable; never faked with a placeholder. */
  openSlotsToday: number | null;
}

export function DirectoryPage({ openSlotsToday }: DirectoryPageProps) {
  const t = useTranslations("public.directory");
  const tCommon = useTranslations("common");
  const locale = useLocale() as AppLocale;

  const [category, setCategory] = useState<BusinessCategory | "">("");
  const [city, setCity] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<BusinessDirectoryItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [hasMore, setHasMore] = useState(false);

  // Filter/page changes always originate from an event handler (button
  // click, input change) -- resetting `page` and flagging `status` as
  // "loading" happens right there (see `updateFilters`/`loadMore` below)
  // rather than in the effect, so every `setState` call inside the effect
  // stays inside its async `.then`/`.catch` callbacks (calling `setState`
  // synchronously from the effect body itself trips
  // `react-hooks/set-state-in-effect`).
  function updateFilters(next: { category?: BusinessCategory | ""; city?: string; query?: string }) {
    if (next.category !== undefined) setCategory(next.category);
    if (next.city !== undefined) setCity(next.city);
    if (next.query !== undefined) setQuery(next.query);
    setPage(1);
    setStatus("loading");
  }

  function loadMore() {
    setPage((p) => p + 1);
    setStatus("loading");
  }

  useEffect(() => {
    let cancelled = false;

    const handle = setTimeout(() => {
      const params = new URLSearchParams({ page: String(page) });
      if (category) params.set("category", category);
      if (city.trim()) params.set("city", city.trim());
      if (query.trim()) params.set("query", query.trim());

      apiFetch<BusinessDirectoryItem[]>(`/public/businesses?${params.toString()}`)
        .then((res) => {
          if (cancelled) return;
          setItems((prev) => (page === 1 ? res : [...prev, ...res]));
          setHasMore(res.length === PAGE_SIZE);
          setStatus("ready");
        })
        .catch(() => {
          if (!cancelled) setStatus("error");
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [category, city, query, page]);

  return (
    <div className="flex flex-1 flex-col">
      {/*
       * Hero: a full-bleed Caspian-night panel (`.dark` scope so tokens flip
       * regardless of the site theme), pulled up under the transparent
       * overlay header (h-14) with the search control as the single object.
       * The real "open slots today" line beneath it is the signature (§3) --
       * a platform-wide truth, not a per-business claim, since the directory
       * has no single business in context. No gradients, no invented
       * marketing sections -- the directory IS the product.
       */}
      <section className="dark -mt-14 bg-background pt-14 text-foreground">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-8 px-4 pt-14 pb-16 text-center sm:pt-20 sm:pb-20">
          <div className={`flex flex-col gap-3 ${REVEAL}`}>
            <h1 className="font-heading text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              {t("title")}
            </h1>
            <p className="mx-auto max-w-xl text-sm text-muted-foreground sm:text-base">
              {t("subtitle")}
            </p>
          </div>

          {/* ONE composed search control: query + city + submit in a single
           * bordered container with a cobalt focus-within ring. Search is
           * live (debounced); submit just gives the control a resolved
           * affordance and a keyboard target. */}
          <form
            role="search"
            aria-label={t("searchLabel")}
            className={`w-full max-w-2xl ${REVEAL} delay-300`}
            onSubmit={(e) => e.preventDefault()}
          >
            <div className="flex flex-col gap-2 rounded-xl border border-input bg-card p-2 text-left shadow-xs transition-[box-shadow,border-color] focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-ring sm:flex-row sm:items-center sm:gap-1 sm:p-1.5">
              <div className="flex flex-1 items-center gap-2 pl-2">
                <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <Label htmlFor="directory-search" className="sr-only">
                  {t("searchLabel")}
                </Label>
                <Input
                  id="directory-search"
                  value={query}
                  onChange={(e) => updateFilters({ query: e.target.value })}
                  placeholder={t("searchPlaceholder")}
                  className="h-9 border-0 bg-transparent px-1 shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent"
                />
              </div>
              <div className="hidden h-6 w-px shrink-0 bg-border sm:block" aria-hidden />
              <div className="flex items-center border-t border-input pt-2 pl-2 sm:w-44 sm:border-0 sm:pt-0 sm:pl-0">
                <Label htmlFor="directory-city" className="sr-only">
                  {t("cityLabel")}
                </Label>
                <Input
                  id="directory-city"
                  value={city}
                  onChange={(e) => updateFilters({ city: e.target.value })}
                  placeholder={t("cityPlaceholder")}
                  className="h-9 border-0 bg-transparent px-1 shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent"
                />
              </div>
              <Button type="submit" className="h-9 shrink-0 px-4">
                {t("searchCta")}
              </Button>
            </div>
          </form>

          {openSlotsToday !== null && (
            <p className={`flex items-center gap-2 text-sm ${REVEAL} delay-600`}>
              <span
                className="size-1.5 shrink-0 animate-saffron-pulse rounded-full bg-saffron"
                aria-hidden
              />
              <span className="text-muted-foreground">{t("openSlotsTodayLabel")}</span>
              <span className="font-heading tnum font-medium">{openSlotsToday}</span>
              <span className="text-muted-foreground">{t("openSlotsSuffix")}</span>
            </p>
          )}
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("categoryLabel")}>
          <Button
            type="button"
            size="sm"
            className="rounded-full"
            variant={category === "" ? "default" : "outline"}
            onClick={() => updateFilters({ category: "" })}
          >
            {t("categoryAll")}
          </Button>
          {CATEGORIES.map((c) => (
            <Button
              key={c}
              type="button"
              size="sm"
              className="rounded-full"
              variant={category === c ? "default" : "outline"}
              onClick={() => updateFilters({ category: c })}
            >
              {categoryLabel(t, c)}
            </Button>
          ))}
        </div>

        {status === "loading" && page === 1 && (
          <p className="text-sm text-muted-foreground">{tCommon("loading")}</p>
        )}

        {status === "error" && <p className="text-sm text-destructive">{t("loadError")}</p>}

        {status === "ready" && items.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-14 text-center">
            <p className="text-sm text-muted-foreground">{t("noResults")}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => updateFilters({ category: "", city: "", query: "" })}
            >
              {t("clearFilters")}
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((business) => (
            <BusinessCard
              key={business.id}
              business={business}
              locale={locale}
              categoryLabel={categoryLabel(t, business.category)}
            />
          ))}
        </div>

        {hasMore && status === "ready" && (
          <Button type="button" variant="outline" className="self-center" onClick={loadMore}>
            {t("loadMore")}
          </Button>
        )}
      </div>
    </div>
  );
}
