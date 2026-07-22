import { BusinessRegisterWizard } from "@/components/business/business-register-wizard";
import { redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/lib/session";

export default async function BusinessRegisterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  return <BusinessRegisterWizard />;
}
