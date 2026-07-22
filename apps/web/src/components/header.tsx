"use client";

import { useTranslations } from "next-intl";

import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { Wordmark } from "@/components/wordmark";
import { useSessionUser } from "@/hooks/use-session-user";
import { Link } from "@/i18n/navigation";

export function Header() {
  const t = useTranslations("header");
  const { status } = useSessionUser();

  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-4">
        <Link href="/">
          <Wordmark className="text-lg" />
        </Link>
        <nav className="flex items-center gap-2">
          <ThemeToggle />
          <LanguageSwitcher />
          {status === "authenticated" ? (
            <Link
              href="/dashboard"
              className="px-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {t("dashboard")}
            </Link>
          ) : (
            <div className="flex items-center gap-3">
              <Link
                href="/login"
                className="px-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                {t("login")}
              </Link>
              <Link
                href="/register"
                className="px-1 text-sm font-medium text-foreground transition-colors hover:text-primary"
              >
                {t("register")}
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
