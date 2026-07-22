"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";
import { formatAzn, formatDdMmYyyyHm } from "@/lib/format";

import type { AdminAuditListItem, AdminStatsDto } from "./types";

export interface AdminDashboardProps {
  initialStats: AdminStatsDto;
  /** Most recent audit entries (already fetched server-side) shown as the activity feed. */
  recentActivity: AdminAuditListItem[];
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

export function AdminDashboard({ initialStats, recentActivity }: AdminDashboardProps) {
  const t = useTranslations("admin.dashboard");
  const tAudit = useTranslations("admin.audit");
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("pageTitle")}</h1>
        <div className="flex items-center gap-1 rounded-lg border bg-card p-1 shadow-xs">
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={loading}
            aria-label={t("prevMonth")}
            onClick={() => loadMonth(shiftMonth(stats.month, -1))}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="tnum min-w-16 text-center text-sm font-medium">{stats.month}</span>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={loading}
            aria-label={t("nextMonth")}
            onClick={() => loadMonth(shiftMonth(stats.month, 1))}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
      </div>

      {/* Stat row -- only metrics the stats API already returns. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">{t("mrrTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="tnum font-heading text-3xl font-semibold tracking-tight">
              {formatAzn(Number(stats.mrr))}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">{t("churnTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="tnum font-heading text-3xl font-semibold tracking-tight">{stats.churn}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">
              {t("businessesByStatusTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {BUSINESS_STATUSES.map((status) => (
              <div key={status} className="flex items-center justify-between">
                <span className="text-muted-foreground">{tBusinessStatus(status)}</span>
                <span className="tnum font-heading font-semibold">
                  {stats.businessesByStatus[status]}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm text-muted-foreground">
              {t("businessesByPlanTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-1 text-sm">
            {PLANS.map((plan) => (
              <div key={plan} className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {plan === "STANDARD" ? tPlan("planStandardName") : tPlan("planPremiumName")}
                </span>
                <span className="tnum font-heading font-semibold">
                  {stats.businessesByPlan[plan]}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("invoiceBreakdownTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
              {INVOICE_STATUSES.map((status) => (
                <div key={status} className="flex flex-col gap-0.5">
                  <span className="truncate text-xs font-medium text-muted-foreground">
                    {tInvoiceStatus(status)}
                  </span>
                  <span className="tnum font-heading text-xl font-semibold">
                    {stats.invoiceStatusBreakdown[status]}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="grid-cols-[1fr_auto]">
            <CardTitle>{t("recentActivityTitle")}</CardTitle>
            <Link
              href="/admin/audit"
              className="text-sm font-medium text-primary hover:underline"
            >
              {t("recentActivityViewAll")}
            </Link>
          </CardHeader>
          <CardContent>
            {recentActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("recentActivityEmpty")}</p>
            ) : (
              <ul className="flex flex-col">
                {recentActivity.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-baseline gap-3 border-b py-2 text-sm last:border-b-0"
                  >
                    <span className="tnum shrink-0 text-xs text-muted-foreground">
                      {formatDdMmYyyyHm(entry.createdAt)}
                    </span>
                    <span className="min-w-0 truncate">
                      {entry.actorEmail ?? entry.actorId ?? tAudit("systemActor")}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                      {entry.action}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
