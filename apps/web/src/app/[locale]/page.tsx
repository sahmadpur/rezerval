import { BRAND_NAME } from "@rezerval/shared";
import { useTranslations } from "next-intl";

import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default function LandingPage() {
  const t = useTranslations("landing");

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <h1 className="max-w-md text-2xl font-semibold tracking-tight sm:text-3xl">
        {t("title", { brand: BRAND_NAME })}
      </h1>
      <p className="max-w-sm text-muted-foreground">{t("subtitle")}</p>
      <Link href="/register" className={buttonVariants({ size: "lg", className: "h-11 px-6" })}>
        {t("cta")}
      </Link>
    </div>
  );
}
