"use client";

import {
  CalendarDays,
  CreditCard,
  Gauge,
  LayoutDashboard,
  Menu,
  ScrollText,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { LanguageSwitcher } from "@/components/language-switcher";
import { LogoutButton } from "@/components/dashboard/logout-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Wordmark } from "@/components/wordmark";
import { useSessionUser } from "@/hooks/use-session-user";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/*
 * Caspian app shell (§4.1) for authenticated business/admin surfaces.
 *
 * - Desktop (≥1024px): fixed 248px sidebar (wordmark, context label, icon+label
 *   nav, bottom cluster: theme, language, user email + logout) plus a sticky
 *   h-14 topbar carrying the page title (display face) and an actions slot.
 * - Mobile: h-14 topbar with wordmark + hamburger opening a left sheet with the
 *   same nav; the page title renders in a row below the topbar.
 *
 * Labels: `AppShell` takes already-translated labels (`AppShellNavItem`).
 * The route lists live here as `BUSINESS_NAV` / `ADMIN_NAV` config items whose
 * `labelKey`s belong to the `nav` i18n namespace; call `useAppShellNav(config)`
 * (client) to resolve them, or map them yourself with
 * `useTranslations("nav")` / `getTranslations("nav")`.
 */

/** A nav entry ready to render: label already translated. */
export interface AppShellNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** A nav entry as configured: `labelKey` refers to the `nav` i18n namespace. */
export interface AppShellNavConfigItem {
  href: string;
  labelKey: "dashboard" | "calendar" | "settings" | "billing" | "overview" | "users" | "audit";
  icon: LucideIcon;
}

export const BUSINESS_NAV: readonly AppShellNavConfigItem[] = [
  { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
  { href: "/business/calendar", labelKey: "calendar", icon: CalendarDays },
  { href: "/business/settings", labelKey: "settings", icon: Settings },
  { href: "/business/billing", labelKey: "billing", icon: CreditCard },
] as const;

export const ADMIN_NAV: readonly AppShellNavConfigItem[] = [
  { href: "/admin", labelKey: "overview", icon: Gauge },
  { href: "/admin/users", labelKey: "users", icon: Users },
  { href: "/admin/billing", labelKey: "billing", icon: CreditCard },
  { href: "/admin/audit", labelKey: "audit", icon: ScrollText },
] as const;

/** Resolves nav config items into rendered items via the `nav` namespace. */
export function useAppShellNav(config: readonly AppShellNavConfigItem[]): AppShellNavItem[] {
  const t = useTranslations("nav");
  return config.map(({ href, labelKey, icon }) => ({ href, icon, label: t(labelKey) }));
}

export interface AppShellProps {
  /** Sidebar nav entries with already-translated labels (see `useAppShellNav`). */
  navItems: readonly AppShellNavItem[];
  /** Context line under the wordmark: business name, or "Admin". */
  contextLabel: string;
  /** Page title shown in the topbar (desktop) / below it (mobile). */
  title: React.ReactNode;
  /** Optional right-side topbar actions (buttons, toolbars). */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** Longest-prefix match so `/admin` doesn't light up on `/admin/users`. */
function findActiveHref(navItems: readonly AppShellNavItem[], pathname: string): string | null {
  let active: string | null = null;
  for (const { href } of navItems) {
    if (pathname !== href && !pathname.startsWith(`${href}/`)) continue;
    if (active === null || href.length > active.length) active = href;
  }
  return active;
}

function NavList({
  navItems,
  activeHref,
  onNavigate,
}: {
  navItems: readonly AppShellNavItem[];
  activeHref: string | null;
  onNavigate?: () => void;
}) {
  return (
    <ul className="space-y-1">
      {navItems.map(({ href, label, icon: Icon }) => {
        const isActive = href === activeHref;
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={isActive ? "page" : undefined}
              onClick={onNavigate}
              className={cn(
                "relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-secondary text-primary before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SidebarFooter() {
  const { user } = useSessionUser();

  return (
    <div className="space-y-2 border-t border-sidebar-border px-3 py-3">
      <div className="flex items-center gap-1">
        <ThemeToggle />
        <LanguageSwitcher />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate pl-1 text-xs text-muted-foreground">
          {user?.email ?? "…"}
        </span>
        <LogoutButton />
      </div>
    </div>
  );
}

export function AppShell({ navItems, contextLabel, title, actions, children }: AppShellProps) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);
  const activeHref = findActiveHref(navItems, pathname);

  return (
    <div className="flex min-h-dvh w-full">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="px-5 pt-5">
          <Link href="/" className="inline-block">
            <Wordmark className="text-lg" />
          </Link>
          <p className="mt-1 truncate text-xs font-medium text-muted-foreground">{contextLabel}</p>
        </div>
        <nav aria-label={contextLabel} className="mt-6 flex-1 overflow-y-auto px-3">
          <NavList navItems={navItems} activeHref={activeHref} />
        </nav>
        <SidebarFooter />
      </aside>

      {/* Mobile nav sheet */}
      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent className="top-0 left-0 h-dvh w-72 max-w-[calc(100%-3rem)] translate-x-0 translate-y-0 gap-0 rounded-none border-r border-sidebar-border bg-sidebar p-0 sm:max-w-72">
          <div className="flex h-full flex-col">
            <div className="px-5 pt-5">
              <DialogTitle>
                <Wordmark className="text-lg" />
              </DialogTitle>
              <p className="mt-1 truncate text-xs font-medium text-muted-foreground">
                {contextLabel}
              </p>
            </div>
            <nav aria-label={contextLabel} className="mt-6 flex-1 overflow-y-auto px-3">
              <NavList
                navItems={navItems}
                activeHref={activeHref}
                onNavigate={() => setSheetOpen(false)}
              />
            </nav>
            <SidebarFooter />
          </div>
        </DialogContent>
      </Dialog>

      {/* Content column */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur supports-backdrop-filter:bg-background/80 lg:px-6">
          <Button
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            aria-label={t("openMenu")}
            onClick={() => setSheetOpen(true)}
          >
            <Menu className="size-4" aria-hidden />
          </Button>
          <Link href="/" className="lg:hidden">
            <Wordmark className="text-base" />
          </Link>
          <div className="hidden min-w-0 items-center font-heading text-base font-semibold tracking-tight lg:flex">
            {title}
          </div>
          {actions ? <div className="ml-auto flex items-center gap-2">{actions}</div> : null}
        </header>
        <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 lg:px-6">
          <div className="mb-4 font-heading text-lg font-semibold tracking-tight lg:hidden">
            {title}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
