"use client";

import type { InvoiceDto } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { API_BASE_URL, ApiError, apiFetch } from "@/lib/api";
import { formatAzn, formatDdMmYyyy } from "@/lib/format";

import { StatusBadge } from "./status-badge";

const PAYABLE_STATUSES = new Set<InvoiceDto["status"]>(["UNPAID", "OVERDUE"]);

export interface InvoiceTableProps {
  invoices: InvoiceDto[];
}

export function InvoiceTable({ invoices }: InvoiceTableProps) {
  const t = useTranslations("billing.invoices");
  const tCommon = useTranslations("common");

  const [payingId, setPayingId] = useState<string | null>(null);
  const [placeholderDialogOpen, setPlaceholderDialogOpen] = useState(false);

  async function handlePay(invoice: InvoiceDto) {
    setPayingId(invoice.id);
    try {
      const res = await apiFetch<{ redirectUrl: string }>(
        `/billing/invoices/${invoice.id}/pay`,
        { method: "POST" },
      );
      window.location.assign(res.redirectUrl);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 503) {
        setPlaceholderDialogOpen(true);
      } else {
        toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
      }
    } finally {
      setPayingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{t("title")}</h2>

      {invoices.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("number")}</TableHead>
              <TableHead>{t("period")}</TableHead>
              <TableHead>{t("plan")}</TableHead>
              <TableHead>{t("amount")}</TableHead>
              <TableHead>{t("vat")}</TableHead>
              <TableHead>{t("status")}</TableHead>
              <TableHead>{t("actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((invoice) => (
              <TableRow key={invoice.id}>
                <TableCell>{invoice.number}</TableCell>
                <TableCell className="font-ledger">
                  {formatDdMmYyyy(invoice.periodStartIso)} – {formatDdMmYyyy(invoice.periodEndIso)}
                </TableCell>
                <TableCell>{invoice.plan}</TableCell>
                <TableCell className="font-ledger">{formatAzn(invoice.amountAzn)}</TableCell>
                <TableCell>{invoice.vatPercent}%</TableCell>
                <TableCell>
                  <StatusBadge kind="invoice" status={invoice.status} />
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`${API_BASE_URL}/billing/invoices/${invoice.id}/pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-primary underline underline-offset-2"
                    >
                      {t("downloadPdf")}
                    </a>
                    {PAYABLE_STATUSES.has(invoice.status) && (
                      <Button
                        size="sm"
                        onClick={() => handlePay(invoice)}
                        disabled={payingId === invoice.id}
                      >
                        {t("pay")}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={placeholderDialogOpen} onOpenChange={setPlaceholderDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("payDialog.title")}</DialogTitle>
            <DialogDescription>{t("payDialog.message")}</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </div>
  );
}
