"use client";

import { useLocale, useTranslations } from "next-intl";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSessionUser } from "@/hooks/use-session-user";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { apiFetch } from "@/lib/api";

const NEXT_LOCALE_COOKIE = "NEXT_LOCALE";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function LanguageSwitcher() {
  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const router = useRouter();
  const tLocales = useTranslations("locales");
  const tHeader = useTranslations("header");
  const { status } = useSessionUser();

  function handleChange(nextLocale: string | null) {
    if (!nextLocale || nextLocale === locale) return;

    document.cookie = `${NEXT_LOCALE_COOKIE}=${nextLocale}; path=/; max-age=${ONE_YEAR_SECONDS}`;

    if (status === "authenticated") {
      // Best-effort: this endpoint is not implemented by the API yet
      // (see task-1.9 report). Swallow any failure (incl. 404) silently.
      apiFetch<void>("/users/me/language", {
        method: "PATCH",
        body: JSON.stringify({ preferredLanguage: nextLocale }),
      }).catch(() => {});
    }

    router.replace(pathname, { locale: nextLocale as AppLocale });
  }

  return (
    <Select value={locale} onValueChange={handleChange}>
      <SelectTrigger aria-label={tHeader("switchLanguage")} size="sm">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="az">{tLocales("az")}</SelectItem>
        <SelectItem value="ru">{tLocales("ru")}</SelectItem>
        <SelectItem value="en">{tLocales("en")}</SelectItem>
      </SelectContent>
    </Select>
  );
}
