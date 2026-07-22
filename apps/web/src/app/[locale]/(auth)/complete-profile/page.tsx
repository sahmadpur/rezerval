import { CompleteProfileForm } from "@/components/auth/complete-profile-form";
import { AuthShell } from "@/components/layout/auth-shell";
import { redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/lib/session";

export default async function CompleteProfilePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }
  if (session.user.profileComplete) {
    return redirect({ href: "/dashboard", locale });
  }

  return (
    <AuthShell>
      <CompleteProfileForm
        defaultFullName={session.user.fullName}
        defaultLanguage={session.user.preferredLanguage}
      />
    </AuthShell>
  );
}
