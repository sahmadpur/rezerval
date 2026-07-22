"use client";

import type { Role } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { formatDdMmYyyy } from "@/lib/format";
import { cn } from "@/lib/utils";

import { CreateUserDialog } from "./create-user-dialog";
import type { AdminUserDto, AdminUserListResponse } from "./types";

const ROLES: Role[] = ["CUSTOMER", "BUSINESS_OWNER", "ADMIN"];

export interface AdminUsersTabProps {
  initialUsers: AdminUserListResponse;
}

export function AdminUsersTab({ initialUsers }: AdminUsersTabProps) {
  const t = useTranslations("admin.users");
  const tCommon = useTranslations("common");

  const [data, setData] = useState(initialUsers);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [loading, setLoading] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function loadPage(page: number, q: string, r: Role | "") {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (q) params.set("query", q);
      if (r) params.set("role", r);
      const res = await apiFetch<AdminUserListResponse>(`/admin/users?${params}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setLoading(false);
    }
  }

  function handleSearch(event: React.FormEvent) {
    event.preventDefault();
    void loadPage(1, query, role);
  }

  function handleRoleChange(value: string | null) {
    if (!value) return;
    const next = value === "__all__" ? "" : (value as Role);
    setRole(next);
    void loadPage(1, query, next);
  }

  async function toggleDisabled(user: AdminUserDto) {
    setPendingId(user.id);
    try {
      await apiFetch<{ user: AdminUserDto }>(`/admin/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isDisabled: !user.isDisabled }),
      });
      toast.success(user.isDisabled ? t("enableSuccessToast") : t("disableSuccessToast"));
      setData((prev) => ({
        ...prev,
        items: prev.items.map((u) => (u.id === user.id ? { ...u, isDisabled: !u.isDisabled } : u)),
      }));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setPendingId(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("pageTitle")}</h1>

      {/* Compact filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-2 shadow-xs">
        <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="h-8 w-56"
            aria-label={t("searchPlaceholder")}
          />
          <Select value={role || "__all__"} onValueChange={handleRoleChange}>
            <SelectTrigger className="h-8 w-44">
              <SelectValue placeholder={t("roleFilterLabel")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">{t("roleFilterAll")}</SelectItem>
              {ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  {t(`role${r}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit" size="sm" variant="outline" disabled={loading}>
            {t("searchSubmit")}
          </Button>
        </form>

        <CreateUserDialog
          onCreated={(user) =>
            setData((prev) => ({
              ...prev,
              items: [user, ...prev.items],
              total: prev.total + 1,
            }))
          }
        />
      </div>

      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="rounded-lg border bg-card shadow-xs">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-card">
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3">{t("columnEmail")}</TableHead>
                <TableHead className="px-3">{t("columnFullName")}</TableHead>
                <TableHead className="px-3">{t("columnRoles")}</TableHead>
                <TableHead className="px-3">{t("columnStatus")}</TableHead>
                <TableHead className="tnum px-3 text-right">{t("columnCreatedAt")}</TableHead>
                <TableHead className="px-3 text-right">{t("columnActions")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((user) => (
                <TableRow key={user.id} className="h-11">
                  <TableCell className="px-3 font-medium">{user.email}</TableCell>
                  <TableCell className="px-3">{user.fullName}</TableCell>
                  <TableCell className="px-3 text-muted-foreground">
                    {user.roles.map((r) => t(`role${r}`)).join(", ")}
                  </TableCell>
                  <TableCell className="px-3">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                        user.isDisabled
                          ? "bg-muted text-muted-foreground"
                          : "bg-status-confirmed/15 text-status-confirmed",
                      )}
                    >
                      {user.isDisabled ? t("statusDisabled") : t("statusActive")}
                    </span>
                  </TableCell>
                  <TableCell className="tnum px-3 text-right">
                    {formatDdMmYyyy(user.createdAt)}
                  </TableCell>
                  <TableCell className="px-3 text-right">
                    <Button
                      size="sm"
                      variant={user.isDisabled ? "outline" : "destructive"}
                      disabled={pendingId === user.id}
                      onClick={() => toggleDisabled(user)}
                    >
                      {user.isDisabled ? t("enable") : t("disable")}
                    </Button>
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
            onClick={() => loadPage(data.page - 1, query, role)}
          >
            {t("prevPage")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || data.page >= totalPages}
            onClick={() => loadPage(data.page + 1, query, role)}
          >
            {t("nextPage")}
          </Button>
        </div>
      </div>
    </div>
  );
}
