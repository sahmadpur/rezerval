import { getTranslations } from "next-intl/server";

import { AccountTabs } from "@/components/layout/account-tabs";
import { ProfileForm } from "@/components/profile/profile-form";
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
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <AccountTabs active="profile" />
      <div className="flex flex-col gap-6">
        <p className="text-sm text-muted-foreground">{t("description")}</p>
        <ProfileForm
          email={user.email}
          defaultFullName={user.fullName}
          defaultLanguage={user.preferredLanguage}
        />
      </div>
    </div>
  );
}
