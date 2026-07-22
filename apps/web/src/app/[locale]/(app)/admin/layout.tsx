import { AdminShell } from "@/components/admin/admin-shell";

/*
 * Admin surfaces render inside the app shell (sidebar + topbar) instead of
 * the old tab-strip nav. Auth/role guards stay in each page (server side).
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
