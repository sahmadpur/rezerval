import { BusinessSettingsTabs } from "@/components/business-settings/business-settings-tabs";
import type { BusinessOwnerDto } from "@/components/business-settings/types";
import { redirect } from "@/i18n/navigation";
import { ApiError, apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

export default async function BusinessSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }

  let business: BusinessOwnerDto;
  try {
    business = await apiFetchServer<BusinessOwnerDto>("/businesses/mine");
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      return redirect({ href: "/dashboard", locale });
    }
    throw error;
  }

  return <BusinessSettingsTabs initialBusiness={business} />;
}
