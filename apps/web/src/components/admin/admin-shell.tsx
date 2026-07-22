"use client";

import { useTranslations } from "next-intl";

import { ADMIN_NAV, AppShell, useAppShellNav } from "@/components/layout/app-shell";
import { usePathname } from "@/i18n/navigation";

/**
 * Admin chrome (Caspian §4.13): the AppShell wired with `ADMIN_NAV` and the
 * localized "Admin" context label. The topbar title is derived from the
 * active nav item (longest pathname prefix wins), so admin pages don't pass
 * anything -- each page keeps its own real `<h1>` in the content for e2e.
 */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("nav");
  const navItems = useAppShellNav(ADMIN_NAV);
  const pathname = usePathname();

  let title = navItems[0]?.label ?? "";
  let matched = "";
  for (const item of navItems) {
    if (pathname !== item.href && !pathname.startsWith(`${item.href}/`)) continue;
    if (item.href.length > matched.length) {
      matched = item.href;
      title = item.label;
    }
  }

  return (
    <AppShell navItems={navItems} contextLabel={t("adminContext")} title={title}>
      {children}
    </AppShell>
  );
}
