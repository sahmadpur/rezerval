import { getTranslations } from "next-intl/server";

import { ProfileForm } from "@/components/profile/profile-form";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/lib/session";

export default async function ProfilePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  const t = await getTranslations("profile");
  const { user } = session;

  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-4 py-8">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            email={user.email}
            defaultFullName={user.fullName}
            defaultLanguage={user.preferredLanguage}
          />
        </CardContent>
      </Card>
    </div>
  );
}
