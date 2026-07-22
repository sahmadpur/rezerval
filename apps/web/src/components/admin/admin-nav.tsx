import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/admin", key: "dashboard" },
  { href: "/admin/users", key: "users" },
  { href: "/admin/billing", key: "billing" },
  { href: "/admin/audit", key: "audit" },
] as const;

export interface AdminNavProps {
  /** Which item to highlight as current -- one of `ITEMS[number]["href"]`. */
  active: (typeof ITEMS)[number]["href"];
}

/**
 * Light shared nav strip linking the admin dashboard/users/billing/audit
 * pages (Task 5.3). Each page keeps its own layout/container -- this is
 * meant to sit above them, not replace or restructure anything.
 */
export function AdminNav({ active }: AdminNavProps) {
  const t = useTranslations("admin.nav");

  return (
    <nav className="-mx-4 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
      <ul className="-mb-px flex w-max gap-1 sm:w-fit">
        {ITEMS.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className={cn(
                "inline-flex items-center border-b-2 px-3 py-2 text-sm font-medium transition-colors",
                item.href === active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
              aria-current={item.href === active ? "page" : undefined}
            >
              {t(item.key)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
