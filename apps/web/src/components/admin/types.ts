import type { InvoiceStatus } from "@rezerval/shared";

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
