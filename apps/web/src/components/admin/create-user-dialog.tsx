"use client";

import type { Role } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiFetch } from "@/lib/api";

import type { AdminUserDto } from "./types";

const ROLES: Role[] = ["CUSTOMER", "BUSINESS_OWNER", "ADMIN"];

export interface CreateUserDialogProps {
  /** Called after a successful `POST /admin/users` with the newly-created user. */
  onCreated: (user: AdminUserDto) => void;
}

/**
 * Create-user dialog behind `POST /admin/users` (Task 1.8's only path to an
 * `ADMIN` account -- so this is also the only UI that can create one, hence
 * the warning note when `ADMIN` is checked).
 */
export function CreateUserDialog({ onCreated }: CreateUserDialogProps) {
  const t = useTranslations("admin.users.createDialog");
  const tCommon = useTranslations("common");

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [roles, setRoles] = useState<Role[]>(["CUSTOMER"]);
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function toggleRole(role: Role, checked: boolean) {
    setRoles((prev) => (checked ? [...prev, role] : prev.filter((r) => r !== role)));
  }

  function reset() {
    setEmail("");
    setFullName("");
    setRoles(["CUSTOMER"]);
    setPassword("");
    setPhone("");
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: AdminUserDto }>("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email,
          fullName,
          roles,
          ...(password ? { password } : {}),
          ...(phone ? { phone } : {}),
        }),
      });
      toast.success(t("successToast"));
      onCreated(res.user);
      reset();
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>{t("trigger")}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-user-email">{t("emailLabel")}</Label>
            <Input
              id="create-user-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-user-fullName">{t("fullNameLabel")}</Label>
            <Input
              id="create-user-fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>{t("rolesLabel")}</Label>
            <div className="flex flex-col gap-2">
              {ROLES.map((role) => (
                <label key={role} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={roles.includes(role)}
                    onCheckedChange={(checked) => toggleRole(role, checked === true)}
                  />
                  {t(`role${role}`)}
                </label>
              ))}
            </div>
            {roles.includes("ADMIN") && (
              <p className="text-sm text-amber-600 dark:text-amber-400">{t("adminWarning")}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-user-password">{t("passwordLabel")}</Label>
            <Input
              id="create-user-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-user-phone">{t("phoneLabel")}</Label>
            <Input
              id="create-user-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+994501234567"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" disabled={submitting || roles.length === 0}>
              {t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
