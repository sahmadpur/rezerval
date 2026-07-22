import type { InvoiceStatus, Locale, Plan, Role } from "@rezerval/shared";

/**
 * Mirrors `apps/api/prisma/schema.prisma`'s `BusinessStatus` enum. Not part
 * of `@rezerval/shared` -- only the admin dashboard needs it today.
 */
export type BusinessStatus = "ACTIVE" | "READ_ONLY" | "DISABLED";

/**
 * `GET /admin/invoices` item shape (Task 4.3's `AdminInvoiceListItem`).
 * Not part of `@rezerval/shared` -- this is an admin-only projection, kept
 * local to the web app rather than added to the shared package.
 */
export interface AdminInvoiceListItem {
  id: string;
  number: string;
  status: InvoiceStatus;
  /** Already formatted 2dp (e.g. `"30.00"`), no currency suffix -- API returns a string here, unlike the owner-facing InvoiceDto. */
  amountAzn: string;
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
  businessPublicName: string;
}

export interface AdminInvoiceListResponse {
  items: AdminInvoiceListItem[];
  page: number;
  pageSize: number;
  total: number;
}

/** `GET /admin/stats` response shape (Task 5.3's `AdminStatsDto`). */
export interface AdminStatsDto {
  month: string;
  businessesByStatus: Record<BusinessStatus, number>;
  businessesByPlan: Record<Plan, number>;
  /** 2dp string, e.g. `"1234.00"` -- no currency suffix. */
  mrr: string;
  invoiceStatusBreakdown: Record<InvoiceStatus, number>;
  churn: number;
}

/**
 * `GET /admin/users` item shape (Task 1.8's `AdminUserDto`): `SessionUser`
 * plus admin-only fields.
 */
export interface AdminUserDto {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  preferredLanguage: Locale;
  profileComplete: boolean;
  phone: string | null;
  isDisabled: boolean;
  createdAt: string;
}

export interface AdminUserListResponse {
  items: AdminUserDto[];
  page: number;
  pageSize: number;
  total: number;
}

/** `GET /admin/audit` item shape (Task 5.3's `AdminAuditListItem`). */
export interface AdminAuditListItem {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
}

export interface AdminAuditListResponse {
  items: AdminAuditListItem[];
  page: number;
  pageSize: number;
  total: number;
}
