import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type AccountTab = "appointments" | "profile";

/*
 * Caspian account bar (§4.7): display-face page title + horizontal underline
 * tabs linking the two customer surfaces (Appointments / Profile). Active tab
 * gets the cobalt underline. Server-renderable — the active tab is a prop, no
 * client hooks. Labels reuse the pages' existing title keys.
 */
export function AccountTabs({ active }: { active: AccountTab }) {
  const tAppointments = useTranslations("appointments");
  const tProfile = useTranslations("profile");
  const tNav = useTranslations("nav");

  const tabs: {
    key: AccountTab;
    href: "/appointments" | "/profile";
    label: string;
  }[] = [
    {
      key: "appointments",
      href: "/appointments",
      label: tAppointments("title"),
    },
    { key: "profile", href: "/profile", label: tProfile("title") },
  ];

  const activeLabel = tabs.find((tab) => tab.key === active)?.label;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{activeLabel}</h1>
      <nav aria-label={tNav("account")} className="-mb-px flex gap-6 border-b border-border">
        {tabs.map((tab) => {
          const isActive = tab.key === active;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "-mb-px border-b-2 pb-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
