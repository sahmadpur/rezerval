import { AdminDashboard } from "@/components/admin/admin-dashboard";
import type { AdminAuditListResponse, AdminStatsDto } from "@/components/admin/types";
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
  let recentAudit: AdminAuditListResponse;
  try {
    [initialStats, recentAudit] = await Promise.all([
      apiFetchServer<AdminStatsDto>("/admin/stats"),
      apiFetchServer<AdminAuditListResponse>("/admin/audit?page=1"),
    ]);
  } catch (error) {
    if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
      return redirect({ href: "/dashboard", locale });
    }
    throw error;
  }

  return (
    <AdminDashboard initialStats={initialStats} recentActivity={recentAudit.items.slice(0, 8)} />
  );
}
