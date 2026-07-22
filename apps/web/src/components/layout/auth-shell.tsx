import { useTranslations } from "next-intl";

import { DayRail } from "@/components/layout/day-rail";
import { Wordmark } from "@/components/wordmark";
import { Link } from "@/i18n/navigation";

/*
 * Caspian auth shell (§4.6): split layout for the (auth) pages.
 * Left (hidden < 1024px): flat deep "Caspian night" brand panel — scoped via
 * the `.dark` class so tokens resolve to the dark palette regardless of the
 * visitor's theme — with wordmark, localized tagline, and the day-rail motif
 * (subtle radial vignette only; no gradients elsewhere per §1).
 * Right: centered form area, max-w-sm. Pages render their existing forms as
 * children — behaviors, tabs, roles, and testids untouched.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("auth.shell");

  return (
    <div className="flex flex-1">
      <div className="dark relative hidden w-[44%] max-w-xl flex-col justify-between overflow-hidden bg-background p-10 text-foreground lg:flex">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--color-primary)_8%,transparent),transparent_60%)]"
          aria-hidden
        />
        <Link href="/" className="relative z-10 self-start">
          <Wordmark className="text-2xl" />
        </Link>
        <div className="relative z-10 space-y-6">
          <p className="max-w-sm font-heading text-2xl font-semibold tracking-tight text-balance">
            {t("tagline")}
          </p>
          <DayRail />
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
