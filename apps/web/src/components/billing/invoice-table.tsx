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
      <h2 className="font-heading text-lg font-semibold tracking-tight">{t("title")}</h2>

      {invoices.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-9">{t("number")}</TableHead>
                <TableHead className="h-9">{t("period")}</TableHead>
                <TableHead className="h-9">{t("plan")}</TableHead>
                <TableHead className="h-9 text-right">{t("amount")}</TableHead>
                <TableHead className="h-9 text-right">{t("vat")}</TableHead>
                <TableHead className="h-9">{t("status")}</TableHead>
                <TableHead className="h-9 text-right">{t("actions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((invoice) => (
                <TableRow key={invoice.id}>
                  <TableCell className="py-1.5 font-mono text-xs">{invoice.number}</TableCell>
                  <TableCell className="tnum py-1.5">
                    {formatDdMmYyyy(invoice.periodStartIso)} – {formatDdMmYyyy(invoice.periodEndIso)}
                  </TableCell>
                  <TableCell className="py-1.5">{invoice.plan}</TableCell>
                  <TableCell className="tnum py-1.5 text-right font-medium">
                    {formatAzn(invoice.amountAzn)}
                  </TableCell>
                  <TableCell className="tnum py-1.5 text-right">{invoice.vatPercent}%</TableCell>
                  <TableCell className="py-1.5">
                    <StatusBadge kind="invoice" status={invoice.status} />
                  </TableCell>
                  <TableCell className="py-1.5">
                    <div className="flex flex-wrap items-center justify-end gap-2">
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
        </div>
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
