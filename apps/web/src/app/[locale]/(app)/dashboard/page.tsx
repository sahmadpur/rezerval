import type { SubscriptionDto } from "@rezerval/shared";
import { getTranslations } from "next-intl/server";

import { TrialBanner } from "@/components/billing/trial-banner";
import { LogoutButton } from "@/components/dashboard/logout-button";
import { PageTitle } from "@/components/layout/page-shell";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link, redirect } from "@/i18n/navigation";
import { apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

/**
 * Best-effort subscription lookup for the dashboard's trial/grace/locked
 * banner: any failure (no business yet, 401/403, network hiccup) just
 * means "don't show a banner" -- this is a supplementary widget, not a
 * gate, so it never throws.
 */
async function getSubscriptionSafe(): Promise<SubscriptionDto | null> {
  try {
    return await apiFetchServer<SubscriptionDto>("/billing/subscription");
  } catch {
    return null;
  }
}

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  const { user } = session;
  const t = await getTranslations("dashboard");
  const isBusinessOwner = user.roles.includes("BUSINESS_OWNER");
  const isAdmin = user.roles.includes("ADMIN");
  const subscription = isBusinessOwner ? await getSubscriptionSafe() : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <PageTitle
        className="mb-0"
        title={
          <h1 className="font-heading text-2xl font-medium tracking-tight">{t("title")}</h1>
        }
        subtitle={t("welcome", { name: user.fullName })}
        action={<LogoutButton />}
      />

      {!user.profileComplete && (
        <Card className="border-primary/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <p className="text-sm">{t("completeProfileBanner")}</p>
            <Link
              href="/complete-profile"
              className="text-sm font-medium text-foreground hover:underline"
            >
              {t("completeProfileCta")}
            </Link>
          </CardContent>
        </Card>
      )}

      {subscription && <TrialBanner subscription={subscription} billingHref="/business/billing" />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t("customerSection.title")}</CardTitle>
            <CardDescription>{t("customerSection.description")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-4">
            <Link href="/appointments" className="text-sm font-medium text-foreground hover:underline">
              {t("customerSection.appointmentsCta")}
            </Link>
            <Link href="/profile" className="text-sm font-medium text-foreground hover:underline">
              {t("customerSection.profileCta")}
            </Link>
          </CardContent>
        </Card>

        {isBusinessOwner && (
          <Card>
            <CardHeader>
              <CardTitle>{t("businessSection.title")}</CardTitle>
              <CardDescription>{t("businessSection.description")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-4">
              <Link href="/business/settings" className="text-sm font-medium text-foreground hover:underline">
                {t("businessSection.settingsCta")}
              </Link>
              <Link href="/business/billing" className="text-sm font-medium text-foreground hover:underline">
                {t("businessSection.billingCta")}
              </Link>
            </CardContent>
          </Card>
        )}

        {isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle>{t("adminSection.title")}</CardTitle>
              <CardDescription>{t("adminSection.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/admin/billing" className="text-sm font-medium text-foreground hover:underline">
                {t("adminSection.billingCta")}
              </Link>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
