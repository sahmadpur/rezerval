"use client";

import type { InvoiceStatus } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/billing/status-badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError, apiFetch } from "@/lib/api";
import { formatAzn, formatDdMmYyyy } from "@/lib/format";

import type { AdminInvoiceListItem, AdminInvoiceListResponse } from "./types";

const STATUSES: InvoiceStatus[] = ["UNPAID", "OVERDUE", "PAID", "FREE_PERIOD", "VOID"];
const PAYABLE = new Set<InvoiceStatus>(["UNPAID", "OVERDUE"]);

export interface AdminInvoicesTabProps {
  initialInvoices: AdminInvoiceListResponse;
}

type ConfirmAction = { kind: "mark-paid" | "void"; invoice: AdminInvoiceListItem } | null;

export function AdminInvoicesTab({ initialInvoices }: AdminInvoicesTabProps) {
  const t = useTranslations("admin.billing.invoices");
  const tCommon = useTranslations("common");
  const tStatus = useTranslations("billing.status.invoice");

  const [data, setData] = useState(initialInvoices);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "">("");
  const [loading, setLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [submitting, setSubmitting] = useState(false);

  async function loadPage(page: number, status: InvoiceStatus | "") {
    setLoading(true);
    try {
      const query = new URLSearchParams({ page: String(page) });
      if (status) query.set("status", status);
      const res = await apiFetch<AdminInvoiceListResponse>(`/admin/invoices?${query}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setLoading(false);
    }
  }

  function handleFilterChange(value: string) {
    const status = value as InvoiceStatus | "";
    setStatusFilter(status);
    void loadPage(1, status);
  }

  async function handleConfirm() {
    if (!confirmAction) return;
    setSubmitting(true);
    try {
      const path =
        confirmAction.kind === "mark-paid"
          ? `/admin/invoices/${confirmAction.invoice.id}/mark-paid`
          : `/admin/invoices/${confirmAction.invoice.id}/void`;
      await apiFetch<void>(path, { method: "POST" });
      toast.success(
        confirmAction.kind === "mark-paid" ? t("markPaidSuccessToast") : t("voidSuccessToast"),
      );
      setConfirmAction(null);
      await loadPage(data.page, statusFilter);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-4">
      {/* Compact filter toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 shadow-xs">
        <Select
          value={statusFilter || "__all__"}
          onValueChange={(v) => v && handleFilterChange(v === "__all__" ? "" : v)}
        >
          <SelectTrigger className="h-8 w-48">
            <SelectValue placeholder={t("filterLabel")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">{t("filterAll")}</SelectItem>
            {STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {tStatus(status)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="rounded-lg border bg-card shadow-xs">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3">{t("columnBusiness")}</TableHead>
                <TableHead className="px-3">{t("columnNumber")}</TableHead>
                <TableHead className="tnum px-3 text-right">{t("columnAmount")}</TableHead>
                <TableHead className="px-3">{t("columnStatus")}</TableHead>
                <TableHead className="tnum px-3 text-right">{t("columnIssuedAt")}</TableHead>
                <TableHead className="px-3 text-right">{t("columnActions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((invoice) => (
                <TableRow key={invoice.id} className="h-11">
                  <TableCell className="px-3 font-medium">{invoice.businessPublicName}</TableCell>
                  <TableCell className="px-3 font-mono text-xs text-muted-foreground">
                    {invoice.number}
                  </TableCell>
                  <TableCell className="tnum px-3 text-right font-medium">
                    {formatAzn(Number(invoice.amountAzn))}
                  </TableCell>
                  <TableCell className="px-3">
                    <StatusBadge kind="invoice" status={invoice.status} />
                  </TableCell>
                  <TableCell className="tnum px-3 text-right text-muted-foreground">
                    {formatDdMmYyyy(invoice.issuedAt)}
                  </TableCell>
                  <TableCell className="px-3">
                    {PAYABLE.has(invoice.status) && (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setConfirmAction({ kind: "mark-paid", invoice })}
                        >
                          {t("markPaid")}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => setConfirmAction({ kind: "void", invoice })}
                        >
                          {t("void")}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <span className="tnum text-sm text-muted-foreground">
          {t("pageIndicator", { page: data.page })}
        </span>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={loading || data.page <= 1}
            onClick={() => loadPage(data.page - 1, statusFilter)}
          >
            {t("prevPage")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || data.page >= totalPages}
            onClick={() => loadPage(data.page + 1, statusFilter)}
          >
            {t("nextPage")}
          </Button>
        </div>
      </div>

      <AlertDialog open={!!confirmAction} onOpenChange={(open) => !open && setConfirmAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.kind === "mark-paid" ? t("markPaidConfirmTitle") : t("voidConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.kind === "mark-paid"
                ? t("markPaidConfirmDescription")
                : t("voidConfirmDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={submitting} onClick={handleConfirm}>
              {t("confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
