"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError, apiFetch } from "@/lib/api";
import { formatAzn } from "@/lib/format";

import type { AdminStatsDto } from "./types";

export interface AdminDashboardProps {
  initialStats: AdminStatsDto;
}

/** `"2026-07"` -> `{ y: 2026, m: 7 }` (1-indexed month, matching the API's `YYYY-MM`). */
function parseMonth(month: string): { y: number; m: number } {
  const [y, m] = month.split("-").map(Number);
  return { y, m };
}

/** Shifts `month` (`YYYY-MM`) by `delta` calendar months. */
function shiftMonth(month: string, delta: number): string {
  const { y, m } = parseMonth(month);
  const zeroIdx = (m - 1) + delta;
  const newY = y + Math.floor(zeroIdx / 12);
  const newM = ((zeroIdx % 12) + 12) % 12;
  return `${newY}-${String(newM + 1).padStart(2, "0")}`;
}

const BUSINESS_STATUSES = ["ACTIVE", "READ_ONLY", "DISABLED"] as const;
const PLANS = ["STANDARD", "PREMIUM"] as const;
const INVOICE_STATUSES = ["PAID", "FREE_PERIOD", "UNPAID", "OVERDUE", "VOID"] as const;

export function AdminDashboard({ initialStats }: AdminDashboardProps) {
  const t = useTranslations("admin.dashboard");
  const tBusinessStatus = useTranslations("admin.businessStatus");
  const tPlan = useTranslations("business.register.policiesPlan");
  const tInvoiceStatus = useTranslations("billing.status.invoice");
  const tCommon = useTranslations("common");

  const [stats, setStats] = useState(initialStats);
  const [loading, setLoading] = useState(false);

  async function loadMonth(month: string) {
    setLoading(true);
    try {
      const res = await apiFetch<AdminStatsDto>(`/admin/stats?month=${month}`);
      setStats(res);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-medium tracking-tight">{t("pageTitle")}</h1>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            aria-label={t("prevMonth")}
            onClick={() => loadMonth(shiftMonth(stats.month, -1))}
          >
            {"<"}
          </Button>
          <span className="min-w-16 text-center font-ledger text-sm font-medium">{stats.month}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            aria-label={t("nextMonth")}
            onClick={() => loadMonth(shiftMonth(stats.month, 1))}
          >
            {">"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("mrrTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-ledger text-2xl">{formatAzn(Number(stats.mrr))}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("churnTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-ledger text-2xl">{stats.churn}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("businessesByStatusTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {BUSINESS_STATUSES.map((status) => (
              <div key={status} className="flex items-center justify-between">
                <span className="text-muted-foreground">{tBusinessStatus(status)}</span>
                <span className="font-ledger font-medium">{stats.businessesByStatus[status]}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("businessesByPlanTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {PLANS.map((plan) => (
              <div key={plan} className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {plan === "STANDARD" ? tPlan("planStandardName") : tPlan("planPremiumName")}
                </span>
                <span className="font-ledger font-medium">{stats.businessesByPlan[plan]}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("invoiceBreakdownTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                {INVOICE_STATUSES.map((status) => (
                  <TableHead key={status}>{tInvoiceStatus(status)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                {INVOICE_STATUSES.map((status) => (
                  <TableCell key={status} className="font-ledger">
                    {stats.invoiceStatusBreakdown[status]}
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
