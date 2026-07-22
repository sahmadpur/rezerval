import { getTranslations } from "next-intl/server";

import { LanguageSwitcher } from "@/components/language-switcher";
import { Wordmark } from "@/components/wordmark";
import { Link } from "@/i18n/navigation";

const PRODUCT_LINKS = [
  { href: "/", key: "directory" },
  { href: "/business/register", key: "registerBusiness" },
  { href: "/login", key: "login" },
] as const;

/*
 * Caspian public footer (§4.2): three columns on desktop — brand + one-line
 * description, product links (existing routes only), locale switcher + legal
 * line — stacked into a single column on mobile.
 */
export async function Footer() {
  const t = await getTranslations("footer");

  return (
    <footer className="border-t">
      <div className="mx-auto grid w-full max-w-[1200px] gap-8 px-4 py-10 sm:grid-cols-3 lg:px-6">
        <div className="space-y-2">
          <Wordmark className="text-base" />
          <p className="text-sm text-muted-foreground">{t("tagline")}</p>
        </div>
        <nav aria-label={t("productTitle")} className="space-y-2">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t("productTitle")}
          </p>
          <ul className="space-y-1.5">
            {PRODUCT_LINKS.map(({ href, key }) => (
              <li key={key}>
                <Link
                  href={href}
                  className="text-sm text-foreground/80 transition-colors hover:text-foreground"
                >
                  {t(key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-3 sm:justify-self-end">
          <LanguageSwitcher />
          <p className="text-xs text-muted-foreground">
            {t("legal", { year: new Date().getFullYear() })}
          </p>
        </div>
      </div>
    </footer>
  );
}
