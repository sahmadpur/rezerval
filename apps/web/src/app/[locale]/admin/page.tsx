import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { AdminNav } from "@/components/admin/admin-nav";
import type { AdminStatsDto } from "@/components/admin/types";
import { redirect } from "@/i18n/navigation";
import { ApiError, apiFetchServer } from "@/lib/api";
import { getSessionUser } from "@/lib/session";

export default async function AdminDashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await getSessionUser();

  if (!session) {
    return redirect({ href: "/login", locale });
  }
  if (!session.user.roles.includes("ADMIN")) {
    return redirect({ href: "/dashboard", locale });
  }

  let initialStats: AdminStatsDto;
  try {
    initialStats = await apiFetchServer<AdminStatsDto>("/admin/stats");
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      return redirect({ href: "/dashboard", locale });
    }
    throw error;
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="-mt-2 -mb-2">
        <AdminNav active="/admin" />
      </div>
      <AdminDashboard initialStats={initialStats} />
    </div>
  );
}
