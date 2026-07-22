"use client";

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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, apiFetch } from "@/lib/api";

import { StaffForm, type StaffFormValues } from "./staff-form";
import type { BusinessOwnerServiceDto, BusinessOwnerStaffDto } from "./types";

type DialogState = { mode: "create" } | { mode: "edit"; staff: BusinessOwnerStaffDto } | null;

export interface StaffTabProps {
  staff: BusinessOwnerStaffDto[];
  services: BusinessOwnerServiceDto[];
  onStaffChange: (staff: BusinessOwnerStaffDto[]) => void;
}

export function StaffTab({ staff, services, onStaffChange }: StaffTabProps) {
  const t = useTranslations("businessSettings.staff");
  const tCommon = useTranslations("common");

  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessOwnerStaffDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // The staff PATCH contract only accepts `{ name?, serviceIds? }` — there is
  // no `isActive` field to reactivate a soft-deleted staff member (unlike
  // services, which do support `PATCH { isActive: true }`). Since there's no
  // reactivate path, showing inactive staff dimmed with live Edit/Delete
  // buttons would be a dead end; hide them from this list entirely instead.
  const visibleStaff = staff.filter((member) => member.isActive);

  function serviceNames(member: BusinessOwnerStaffDto): string {
    const names = services
      .filter((service) => member.serviceIds.includes(service.id))
      .map((service) => service.nameAz);
    return names.length > 0 ? names.join(", ") : t("noServices");
  }

  async function handleCreate(data: StaffFormValues) {
    setSubmitting(true);
    try {
      const created = await apiFetch<BusinessOwnerStaffDto>("/staff", {
        method: "POST",
        body: JSON.stringify(data),
      });
      onStaffChange([...staff, created]);
      toast.success(t("savedToast"));
      setDialogState(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEdit(id: string, data: StaffFormValues) {
    setSubmitting(true);
    try {
      const updated = await apiFetch<BusinessOwnerStaffDto>(`/staff/${id}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
      onStaffChange(staff.map((s) => (s.id === id ? updated : s)));
      toast.success(t("savedToast"));
      setDialogState(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(member: BusinessOwnerStaffDto) {
    setBusyId(member.id);
    try {
      await apiFetch<void>(`/staff/${member.id}`, { method: "DELETE" });
      onStaffChange(staff.filter((s) => s.id !== member.id));
      toast.success(t("deletedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button onClick={() => setDialogState({ mode: "create" })}>{t("addStaff")}</Button>
      </div>

      {visibleStaff.length === 0 && <p className="text-sm text-muted-foreground">{t("empty")}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {visibleStaff.map((member) => (
          <Card key={member.id}>
            <CardHeader>
              <CardTitle>{member.name}</CardTitle>
              <p className="text-sm text-muted-foreground">{serviceNames(member)}</p>
            </CardHeader>
            <CardContent className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDialogState({ mode: "edit", staff: member })}
              >
                {t("edit")}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setDeleteTarget(member)}
                disabled={busyId === member.id}
              >
                {t("delete")}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!dialogState} onOpenChange={(open) => !open && setDialogState(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialogState?.mode === "edit" ? t("editStaff") : t("newStaff")}</DialogTitle>
          </DialogHeader>
          {dialogState && (
            <StaffForm
              key={dialogState.mode === "edit" ? dialogState.staff.id : "create"}
              idPrefix={dialogState.mode === "edit" ? `staff-${dialogState.staff.id}` : "staff-new"}
              services={services}
              defaultValues={
                dialogState.mode === "edit"
                  ? { name: dialogState.staff.name, serviceIds: dialogState.staff.serviceIds }
                  : undefined
              }
              submitting={submitting}
              onCancel={() => setDialogState(null)}
              onSubmit={(data) =>
                dialogState.mode === "edit" ? handleEdit(dialogState.staff.id, data) : handleCreate(data)
              }
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteConfirmDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("deleteCancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleteTarget && handleDelete(deleteTarget)}
            >
              {t("deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
