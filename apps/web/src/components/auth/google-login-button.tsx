import { useTranslations } from "next-intl";

import { buttonVariants } from "@/components/ui/button";
import { API_ORIGIN } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Plain anchor (full page redirect) to the API's Google OAuth entry point.
 * This is intentionally NOT a client-side fetch: the API issues its own
 * redirects through Google and back to the web app.
 */
export function GoogleLoginButton({ className }: { className?: string }) {
  const t = useTranslations("auth.login");

  return (
    <a
      href={`${API_ORIGIN}/api/v1/auth/google`}
      className={cn(buttonVariants({ variant: "outline" }), "h-10 w-full", className)}
    >
      {t("googleLogin")}
    </a>
  );
}
