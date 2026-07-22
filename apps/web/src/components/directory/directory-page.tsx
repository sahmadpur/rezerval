"use client";

import type { BusinessCategory } from "@rezerval/shared";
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

function categoryLabel(
  t: ReturnType<typeof useTranslations>,
  category: BusinessCategory,
): string {
  return t(`category${category.charAt(0)}${category.slice(1).toLowerCase()}`);
}

export function DirectoryPage() {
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
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-medium tracking-tight sm:text-4xl">
          {t("title")}
        </h1>
        <p className="text-sm text-muted-foreground sm:text-base">{t("subtitle")}</p>
        <div className="mt-2 h-px w-12 bg-primary" aria-hidden />
      </div>

      <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 ring-1 ring-foreground/5 sm:flex-row sm:items-end sm:gap-6 sm:p-5">
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="directory-search">{t("searchLabel")}</Label>
          <Input
            id="directory-search"
            value={query}
            onChange={(e) => updateFilters({ query: e.target.value })}
            placeholder={t("searchPlaceholder")}
          />
        </div>
        <div
          className="hidden self-stretch border-l sm:block"
          aria-hidden
        />
        <div className="flex flex-1 flex-col gap-1.5">
          <Label htmlFor="directory-city">{t("cityLabel")}</Label>
          <Input
            id="directory-city"
            value={city}
            onChange={(e) => updateFilters({ city: e.target.value })}
            placeholder={t("cityPlaceholder")}
          />
        </div>
      </div>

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
        <p className="text-sm text-muted-foreground">{t("noResults")}</p>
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
  );
}
