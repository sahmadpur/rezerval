import { getTranslations } from "next-intl/server";

import { LogoutButton } from "@/components/dashboard/logout-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link, redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/lib/session";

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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("welcome", { name: user.fullName })}</p>
        </div>
        <LogoutButton />
      </div>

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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t("customerSection.title")}</CardTitle>
            <CardDescription>{t("customerSection.description")}</CardDescription>
          </CardHeader>
        </Card>

        {isBusinessOwner && (
          <Card>
            <CardHeader>
              <CardTitle>{t("businessSection.title")}</CardTitle>
              <CardDescription>{t("businessSection.description")}</CardDescription>
            </CardHeader>
          </Card>
        )}

        {isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle>{t("adminSection.title")}</CardTitle>
              <CardDescription>{t("adminSection.description")}</CardDescription>
            </CardHeader>
          </Card>
        )}
      </div>
    </div>
  );
}
