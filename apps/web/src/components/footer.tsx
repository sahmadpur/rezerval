import { getTranslations } from "next-intl/server";

import { Wordmark } from "@/components/wordmark";

export async function Footer() {
  const t = await getTranslations("footer");

  return (
    <footer className="border-t">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-4 px-4">
        <Wordmark className="text-sm" />
        <p className="truncate text-xs text-muted-foreground">{t("tagline")}</p>
      </div>
    </footer>
  );
}
