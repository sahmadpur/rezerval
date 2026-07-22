"use client";

import { BRAND_NAME } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { LanguageSwitcher } from "@/components/language-switcher";
import { useSessionUser } from "@/hooks/use-session-user";
import { Link } from "@/i18n/navigation";

export function Header() {
  const t = useTranslations("header");
  const { status } = useSessionUser();

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-4">
        <Link href="/" className="text-base font-semibold tracking-tight">
          {BRAND_NAME}
        </Link>
        <nav className="flex items-center gap-3">
          <LanguageSwitcher />
          {status === "authenticated" ? (
            <Link href="/dashboard" className="text-sm font-medium hover:underline">
              {t("dashboard")}
            </Link>
          ) : (
            <div className="flex items-center gap-3">
              <Link href="/login" className="text-sm font-medium hover:underline">
                {t("login")}
              </Link>
              <Link href="/register" className="text-sm font-medium hover:underline">
                {t("register")}
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
