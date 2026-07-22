"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";
import { useSessionUser } from "@/hooks/use-session-user";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/*
 * Caspian public header (§4.2). Solid by default; over the landing hero
 * (`/`, or an explicit `variant="overlay"`) it starts transparent and turns
 * solid once the page scrolls. While transparent it sits on the hero's dark
 * Caspian panel, so it scopes itself `.dark` to keep its content legible in
 * the light theme too. Register is a solid cobalt button; login stays a
 * quiet text link.
 */
export function Header({ variant = "solid" }: { variant?: "solid" | "overlay" }) {
  const t = useTranslations("header");
  const { status } = useSessionUser();
  const pathname = usePathname();
  const overlay = variant === "overlay" || pathname === "/";
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!overlay) return;
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [overlay]);

  const solid = !overlay || scrolled;

  return (
    <header
      className={cn(
        "sticky top-0 z-40 transition-colors",
        solid
          ? "border-b bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80"
          : // `text-foreground` is required: children without their own text
            // class would otherwise inherit body's *computed* light-theme ink
            // instead of re-resolving the variable under this `.dark` scope.
            "dark border-b border-transparent bg-transparent text-foreground",
      )}
    >
      <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between gap-2 px-4 lg:px-6">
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
              <Link href="/register" className={buttonVariants({ size: "sm" })}>
                {t("register")}
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
