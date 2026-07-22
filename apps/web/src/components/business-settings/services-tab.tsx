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
import { cn } from "@/lib/utils";

import { ServiceForm, type ServiceFormValues } from "./service-form";
import type { BusinessOwnerServiceDto } from "./types";

type DialogState = { mode: "create" } | { mode: "edit"; service: BusinessOwnerServiceDto } | null;

export interface ServicesTabProps {
  services: BusinessOwnerServiceDto[];
  onServicesChange: (services: BusinessOwnerServiceDto[]) => void;
}

export function ServicesTab({ services, onServicesChange }: ServicesTabProps) {
  const t = useTranslations("businessSettings.services");
  const tCommon = useTranslations("common");

  const [dialogState, setDialogState] = useState<DialogState>(null);
  const [deleteTarget, setDeleteTarget] = useState<BusinessOwnerServiceDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleCreate(data: ServiceFormValues) {
    setSubmitting(true);
    try {
      const created = await apiFetch<BusinessOwnerServiceDto>("/services", {
        method: "POST",
        body: JSON.stringify(data),
      });
      onServicesChange([...services, created]);
      toast.success(t("savedToast"));
      setDialogState(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEdit(id: string, data: ServiceFormValues) {
    setSubmitting(true);
    try {
      const updated = await apiFetch<BusinessOwnerServiceDto>(`/services/${id}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      });
      onServicesChange(services.map((s) => (s.id === id ? updated : s)));
      toast.success(t("savedToast"));
      setDialogState(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(service: BusinessOwnerServiceDto) {
    setBusyId(service.id);
    try {
      await apiFetch<void>(`/services/${service.id}`, { method: "DELETE" });
      onServicesChange(services.filter((s) => s.id !== service.id));
      toast.success(t("deletedToast"));
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        toast.error(t("lastActiveError"));
      } else {
        toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
      }
    } finally {
      setBusyId(null);
      setDeleteTarget(null);
    }
  }

  async function handleReactivate(service: BusinessOwnerServiceDto) {
    setBusyId(service.id);
    try {
      const updated = await apiFetch<BusinessOwnerServiceDto>(`/services/${service.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: true }),
      });
      onServicesChange(services.map((s) => (s.id === service.id ? updated : s)));
      toast.success(t("reactivatedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <Button onClick={() => setDialogState({ mode: "create" })}>{t("addService")}</Button>
      </div>

      {services.length === 0 && <p className="text-sm text-muted-foreground">{t("empty")}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {services.map((service) => (
          <Card key={service.id} className={cn(!service.isActive && "opacity-50")}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span>{service.nameAz}</span>
                {!service.isActive && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {t("inactiveBadge")}
                  </span>
                )}
              </CardTitle>
              <p className="font-ledger text-sm text-muted-foreground">
                {t("durationValue", { minutes: service.durationMin })}
                {" · "}
                {t("priceValue", { price: service.priceAzn.toFixed(2) })}
                {service.bufferMin > 0 && ` · ${t("bufferValue", { minutes: service.bufferMin })}`}
              </p>
            </CardHeader>
            <CardContent className="flex gap-2">
              {service.isActive ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDialogState({ mode: "edit", service })}
                  >
                    {t("edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => setDeleteTarget(service)}
                    disabled={busyId === service.id}
                  >
                    {t("delete")}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleReactivate(service)}
                  disabled={busyId === service.id}
                >
                  {t("reactivate")}
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={!!dialogState} onOpenChange={(open) => !open && setDialogState(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialogState?.mode === "edit" ? t("editService") : t("newService")}
            </DialogTitle>
          </DialogHeader>
          {dialogState && (
            <ServiceForm
              key={dialogState.mode === "edit" ? dialogState.service.id : "create"}
              idPrefix={dialogState.mode === "edit" ? `service-${dialogState.service.id}` : "service-new"}
              defaultValues={
                dialogState.mode === "edit"
                  ? {
                      nameAz: dialogState.service.nameAz,
                      nameRu: dialogState.service.nameRu ?? "",
                      nameEn: dialogState.service.nameEn ?? "",
                      durationMin: dialogState.service.durationMin,
                      priceAzn: dialogState.service.priceAzn,
                      bufferMin: dialogState.service.bufferMin,
                    }
                  : undefined
              }
              submitting={submitting}
              onCancel={() => setDialogState(null)}
              onSubmit={(data) =>
                dialogState.mode === "edit" ? handleEdit(dialogState.service.id, data) : handleCreate(data)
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
