"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { phoneAzSchema } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { PhoneInput } from "@/components/auth/phone-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import type { WalkInPayload } from "./api";
import { cellToIso, minutesToLabel } from "./time";
import type { CalendarCellTarget, CalendarService, CalendarStaff } from "./types";

/** Sentinel `staffId` select value meaning "any staff" -- omitted from the payload. */
const ANY_STAFF = "__any__";

const walkInFormSchema = z.object({
  serviceId: z.string().min(1, "required"),
  staffId: z.string(),
  walkInName: z.string().min(1, "required"),
  walkInPhone: phoneAzSchema,
});

type WalkInFormValues = z.infer<typeof walkInFormSchema>;

export interface WalkInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The empty cell that was clicked -- `null` while the dialog is closed. */
  target: CalendarCellTarget | null;
  services: CalendarService[];
  staff: CalendarStaff[];
  submitting: boolean;
  onSubmit: (payload: WalkInPayload) => void | Promise<void>;
}

/**
 * Click-an-empty-cell dialog: service select, staff select (preset from
 * the clicked column, "any staff" otherwise), the clicked cell's time
 * (fixed, shown for confirmation), and name/phone inputs. Phone validates
 * against `phoneAzSchema` from `@rezerval/shared` (+994 + 9 digits) via
 * the shared `PhoneInput` widget.
 */
export function WalkInDialog({
  open,
  onOpenChange,
  target,
  services,
  staff,
  submitting,
  onSubmit,
}: WalkInDialogProps) {
  const t = useTranslations("business.calendar.walkIn");
  const tCommon = useTranslations("common");

  const activeServices = services.filter((s) => s.isActive);
  const defaultServiceId = activeServices[0]?.id ?? "";

  const {
    control,
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<WalkInFormValues>({
    resolver: zodResolver(walkInFormSchema),
    defaultValues: {
      serviceId: defaultServiceId,
      staffId: target?.staffId ?? ANY_STAFF,
      walkInName: "",
      walkInPhone: "+994",
    },
  });

  // A single dialog instance is reused across every empty-cell click, so
  // its form state must reset each time it (re)opens for a new target --
  // otherwise the previous click's name/phone would linger.
  useEffect(() => {
    if (open) {
      reset({
        serviceId: defaultServiceId,
        staffId: target?.staffId ?? ANY_STAFF,
        walkInName: "",
        walkInPhone: "+994",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.dateKey, target?.minutes, target?.staffId]);

  const selectedServiceId = watch("serviceId");
  const selectedStaffId = watch("staffId");
  const eligibleStaff = staff.filter(
    (member) => member.isActive && (!selectedServiceId || member.serviceIds.includes(selectedServiceId)),
  );

  // Switching the service can drop the currently-selected staff member from
  // the eligible list (they don't perform the new service) -- fall back to
  // "any staff" rather than silently submitting a staffId the API would 400 on.
  useEffect(() => {
    if (selectedStaffId !== ANY_STAFF && !eligibleStaff.some((member) => member.id === selectedStaffId)) {
      setValue("staffId", ANY_STAFF);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedServiceId]);

  const busy = submitting || isSubmitting;

  const submit = handleSubmit((data) => {
    if (!target) return;
    const payload: WalkInPayload = {
      serviceId: data.serviceId,
      startsAtIso: cellToIso(target.dateKey, target.minutes),
      walkInName: data.walkInName,
      walkInPhone: data.walkInPhone,
    };
    if (data.staffId !== ANY_STAFF) payload.staffId = data.staffId;
    return onSubmit(payload);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>

        {activeServices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noServicesError")}</p>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {target && (
              <div className="flex flex-col gap-1.5">
                <Label>{t("timeLabel")}</Label>
                <p className="tnum font-heading text-sm font-medium">{minutesToLabel(target.minutes)}</p>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="walkin-service">{t("serviceLabel")}</Label>
              <Controller
                control={control}
                name="serviceId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="walkin-service" className="w-full">
                      <SelectValue placeholder={t("selectServicePlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {activeServices.map((service) => (
                        <SelectItem key={service.id} value={service.id}>
                          {service.nameAz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="walkin-staff">{t("staffLabel")}</Label>
              <Controller
                control={control}
                name="staffId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="walkin-staff" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY_STAFF}>{t("anyStaffOption")}</SelectItem>
                      {eligibleStaff.map((member) => (
                        <SelectItem key={member.id} value={member.id}>
                          {member.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="walkin-name">{t("nameLabel")}</Label>
              <Input
                id="walkin-name"
                placeholder={t("namePlaceholder")}
                aria-invalid={!!errors.walkInName}
                {...register("walkInName")}
              />
              {errors.walkInName && (
                <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="walkin-phone">{t("phoneLabel")}</Label>
              <Controller
                control={control}
                name="walkInPhone"
                render={({ field }) => (
                  <PhoneInput
                    id="walkin-phone"
                    value={field.value}
                    onValueChange={field.onChange}
                    aria-invalid={!!errors.walkInPhone}
                  />
                )}
              />
              {errors.walkInPhone && (
                <p className="text-sm text-destructive">{tCommon("invalidPhone")}</p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={busy}>
                {t("submit")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
