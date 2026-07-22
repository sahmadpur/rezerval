"use client";

import type { BookingStatus } from "@rezerval/shared";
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
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";
import { formatAzn } from "@/lib/format";
import { cn } from "@/lib/utils";

import { formatDdMmYyyy, formatDdMmYyyyHHmm, formatHHmm } from "./format";
import { cancellationCutoff, isWithinCancellationWindow } from "./policy";
import { RescheduleDialog } from "./reschedule-dialog";
import type { DisplayBooking } from "./types";

/** Statuses the cancel/reschedule actions apply to (mirrors `ACTIVE_STATUSES` in `bookings.service.ts`). */
const ACTIVE_STATUSES: BookingStatus[] = ["PENDING", "CONFIRMED"];

const STATUS_COLORS: Record<BookingStatus, string> = {
  PENDING: "text-status-pending bg-status-pending/15",
  CONFIRMED: "text-status-confirmed bg-status-confirmed/15",
  COMPLETED: "text-status-completed bg-status-completed/15",
  CANCELLED_BY_CUSTOMER: "text-muted-foreground bg-muted line-through",
  CANCELLED_BY_BUSINESS: "text-muted-foreground bg-muted line-through",
  NO_SHOW: "text-destructive bg-destructive/15",
};

export interface AppointmentCardProps {
  booking: DisplayBooking;
  /** Called after a successful cancel with the booking's id -- the parent list moves it to "past". */
  onCancelled: (bookingId: string) => void;
  /** Called after a successful reschedule with the newly-created booking (the old one is now cancelled). */
  onRescheduled: (updated: DisplayBooking) => void;
}

/**
 * One appointment row: business/service/staff, status, price, and (while
 * `PENDING`/`CONFIRMED`) cancel + reschedule actions gated client-side by
 * the cancellation window. The client-side gate is a courtesy only -- the
 * server re-checks the same window on every cancel/reschedule request and
 * is the sole authority (see `handleCancel`'s `POLICY_WINDOW` handling and
 * `RescheduleDialog`).
 */
export function AppointmentCard({ booking, onCancelled, onRescheduled }: AppointmentCardProps) {
  const t = useTranslations("appointments");
  const tCommon = useTranslations("common");

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const isActive = ACTIVE_STATUSES.includes(booking.status);
  const cancellable =
    isActive && isWithinCancellationWindow(booking.startsAtIso, booking.cancellationPolicyHours, new Date());

  const cutoffCaption =
    isActive && booking.cancellationPolicyHours !== null
      ? cancellable
        ? t("cancellableUntil", {
            date: formatDdMmYyyyHHmm(
              cancellationCutoff(booking.startsAtIso, booking.cancellationPolicyHours).toISOString(),
            ),
          })
        : t("cancellationWindowPassed")
      : null;

  async function handleCancel() {
    setCancelling(true);
    try {
      await apiFetch<unknown>(`/bookings/${booking.id}/cancel`, { method: "POST" });
      toast.success(t("cancelSuccessToast"));
      setConfirmOpen(false);
      onCancelled(booking.id);
    } catch (err) {
      if (err instanceof ApiError && err.error === "POLICY_WINDOW") {
        toast.error(t("cancelPolicyWindowError"));
      } else {
        toast.error(err instanceof ApiError ? err.message : t("genericActionError"));
      }
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          {booking.businessSlug ? (
            <Link href={`/b/${booking.businessSlug}`} className="font-medium hover:underline">
              {booking.businessName ?? t("unknownBusiness")}
            </Link>
          ) : (
            <p className="font-medium">{booking.businessName ?? t("unknownBusiness")}</p>
          )}
          <p className="text-sm text-muted-foreground">
            {booking.serviceName ?? t("unknownService")}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-medium",
            STATUS_COLORS[booking.status],
          )}
        >
          {t(`status.${booking.status}`)}
        </span>
      </CardHeader>

      <CardContent className="flex flex-col gap-2">
        <div className="w-fit min-w-24">
          <p className="font-ledger border-b border-foreground/15 pb-1 text-sm">
            {formatDdMmYyyy(booking.startsAtIso)}
          </p>
          <p className="font-ledger pt-1 text-sm">{formatHHmm(booking.startsAtIso)}</p>
        </div>
        {booking.staffName && (
          <p className="text-sm text-muted-foreground">
            {t("staffLabel", { name: booking.staffName })}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {t("priceLabel", { price: formatAzn(booking.priceAzn) })}
        </p>

        {isActive && (
          <div className="mt-2 flex flex-col gap-2">
            {cutoffCaption && (
              <p
                className={cn(
                  "text-xs",
                  cancellable ? "text-muted-foreground" : "text-destructive",
                )}
              >
                {cutoffCaption}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!cancellable}
                title={cancellable ? undefined : t("cancellationWindowPassed")}
                onClick={() => setConfirmOpen(true)}
              >
                {t("cancelAction")}
              </Button>
              {booking.businessSlug ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!cancellable}
                  title={cancellable ? undefined : t("cancellationWindowPassed")}
                  onClick={() => setRescheduleOpen(true)}
                >
                  {t("rescheduleAction")}
                </Button>
              ) : (
                <span
                  className="self-center text-xs text-muted-foreground"
                  title={t("rescheduleUnavailable")}
                >
                  {t("rescheduleUnavailable")}
                </span>
              )}
            </div>
          </div>
        )}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("cancelConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("cancelConfirmDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={cancelling} onClick={handleCancel}>
              {t("cancelConfirmAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {booking.businessSlug && rescheduleOpen && (
        <RescheduleDialog
          open={rescheduleOpen}
          onOpenChange={setRescheduleOpen}
          booking={booking}
          businessSlug={booking.businessSlug}
          onRescheduled={(updated) => {
            setRescheduleOpen(false);
            onRescheduled(updated);
          }}
        />
      )}
    </Card>
  );
}
