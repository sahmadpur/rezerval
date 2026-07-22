"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiError, apiFetch } from "@/lib/api";
import { formatDdMmYyyyHm } from "@/lib/format";

import type { AdminAuditListResponse } from "./types";

export interface AdminAuditTabProps {
  initialAudit: AdminAuditListResponse;
}

export function AdminAuditTab({ initialAudit }: AdminAuditTabProps) {
  const t = useTranslations("admin.audit");
  const tCommon = useTranslations("common");

  const [data, setData] = useState(initialAudit);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadPage(page: number, actionFilter: string, actorFilter: string) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (actionFilter) params.set("action", actionFilter);
      if (actorFilter) params.set("actor", actorFilter);
      const res = await apiFetch<AdminAuditListResponse>(`/admin/audit?${params}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setLoading(false);
    }
  }

  function handleFilter(event: React.FormEvent) {
    event.preventDefault();
    void loadPage(1, action, actor);
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("pageTitle")}</h1>

      {/* Compact filter toolbar */}
      <form
        onSubmit={handleFilter}
        className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-2 shadow-xs"
      >
        <Input
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder={t("actionFilterPlaceholder")}
          className="h-8 w-56"
          aria-label={t("actionFilterPlaceholder")}
        />
        <Input
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          placeholder={t("actorFilterPlaceholder")}
          className="h-8 w-56"
          aria-label={t("actorFilterPlaceholder")}
        />
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          {t("filterSubmit")}
        </Button>
      </form>

      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="rounded-lg border bg-card shadow-xs">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow className="hover:bg-transparent">
                <TableHead className="tnum px-3">{t("columnCreatedAt")}</TableHead>
                <TableHead className="px-3">{t("columnActor")}</TableHead>
                <TableHead className="px-3">{t("columnAction")}</TableHead>
                <TableHead className="px-3">{t("columnTarget")}</TableHead>
                <TableHead className="px-3 text-right">{t("columnIp")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((row) => (
                <TableRow key={row.id} className="h-11">
                  <TableCell className="tnum px-3 text-muted-foreground">
                    {formatDdMmYyyyHm(row.createdAt)}
                  </TableCell>
                  <TableCell className="px-3 font-medium">
                    {row.actorEmail ?? row.actorId ?? t("systemActor")}
                  </TableCell>
                  <TableCell className="px-3 font-mono text-xs">{row.action}</TableCell>
                  <TableCell className="max-w-56 truncate px-3 text-muted-foreground">
                    {row.targetType ? `${row.targetType}:${row.targetId ?? ""}` : "—"}
                  </TableCell>
                  <TableCell className="tnum px-3 text-right text-muted-foreground">
                    {row.ip ?? "—"}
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
            onClick={() => loadPage(data.page - 1, action, actor)}
          >
            {t("prevPage")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || data.page >= totalPages}
            onClick={() => loadPage(data.page + 1, action, actor)}
          >
            {t("nextPage")}
          </Button>
        </div>
      </div>
    </div>
  );
}
