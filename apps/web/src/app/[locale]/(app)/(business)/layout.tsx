"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import {
  AppShell,
  BUSINESS_NAV,
  useAppShellNav,
} from "@/components/layout/app-shell";
import { ShellActionsSetterContext } from "@/components/layout/shell-actions";
import { usePathname } from "@/i18n/navigation";
import { apiFetch } from "@/lib/api";

/*
 * Business app shell wiring (§4.1/§4.8–4.11): `/dashboard` and
 * `/business/{calendar,settings,billing}` share one AppShell with the
 * business nav.
 *
 * - Context label: the owner's business name (`GET /businesses/mine`,
 *   client-side -- the shell is a client component). While loading, or for
 *   signed-in users without a business (customers/admins land on
 *   `/dashboard` too), it falls back to the localized `nav.business` label.
 * - Topbar title: derived from the active nav item (longest prefix match on
 *   `BUSINESS_NAV`), so it always mirrors the sidebar. Pages keep their own
 *   real `<h1>` in the content column (e2e selects on headings).
 * - Topbar actions: pages lift buttons into the topbar by rendering
 *   `<ShellActions>` (see `components/layout/shell-actions.tsx`); the state
 *   lives here and feeds `AppShell`'s `actions` prop.
 */

/** Longest-prefix match against the nav config (mirrors AppShell's active-item rule). */
function activeNavLabel(navItems: { href: string; label: string }[], pathname: string): string | null {
  let best: { href: string; label: string } | null = null;
  for (const item of navItems) {
    if (pathname !== item.href && !pathname.startsWith(`${item.href}/`)) continue;
    if (best === null || item.href.length > best.href.length) best = item;
  }
  return best?.label ?? null;
}

export default function BusinessLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const navItems = useAppShellNav(BUSINESS_NAV);

  const [businessName, setBusinessName] = useState<string | null>(null);
  const [actions, setActions] = useState<React.ReactNode>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ publicName?: string }>("/businesses/mine")
      .then((business) => {
        if (!cancelled && typeof business.publicName === "string" && business.publicName) {
          setBusinessName(business.publicName);
        }
      })
      .catch(() => {
        // No business (customer/admin on /dashboard) or transient failure:
        // keep the localized fallback label.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const title = activeNavLabel(navItems, pathname) ?? t("business");

  return (
    <ShellActionsSetterContext.Provider value={setActions}>
      <AppShell
        navItems={navItems}
        contextLabel={businessName ?? t("business")}
        title={<span className="truncate">{title}</span>}
        actions={actions}
      >
        {children}
      </AppShell>
    </ShellActionsSetterContext.Provider>
  );
}
