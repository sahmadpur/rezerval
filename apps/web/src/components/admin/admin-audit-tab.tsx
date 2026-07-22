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
      <h1 className="font-heading text-2xl font-medium tracking-tight">{t("pageTitle")}</h1>

      <form onSubmit={handleFilter} className="flex flex-wrap items-center gap-2">
        <Input
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder={t("actionFilterPlaceholder")}
          className="w-56"
          aria-label={t("actionFilterPlaceholder")}
        />
        <Input
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          placeholder={t("actorFilterPlaceholder")}
          className="w-56"
          aria-label={t("actorFilterPlaceholder")}
        />
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          {t("filterSubmit")}
        </Button>
      </form>

      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("columnCreatedAt")}</TableHead>
              <TableHead>{t("columnActor")}</TableHead>
              <TableHead>{t("columnAction")}</TableHead>
              <TableHead>{t("columnTarget")}</TableHead>
              <TableHead>{t("columnIp")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-ledger">{formatDdMmYyyyHm(row.createdAt)}</TableCell>
                <TableCell>{row.actorEmail ?? row.actorId ?? t("systemActor")}</TableCell>
                <TableCell>{row.action}</TableCell>
                <TableCell>
                  {row.targetType ? `${row.targetType}:${row.targetId ?? ""}` : "—"}
                </TableCell>
                <TableCell>{row.ip ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{t("pageIndicator", { page: data.page })}</span>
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
