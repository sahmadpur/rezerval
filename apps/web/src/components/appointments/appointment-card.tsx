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

/** 4px left status rail (§4.7) — status token color per state, stone for cancelled. */
const STATUS_RAILS: Record<BookingStatus, string> = {
  PENDING: "bg-status-pending",
  CONFIRMED: "bg-status-confirmed",
  COMPLETED: "bg-status-completed",
  CANCELLED_BY_CUSTOMER: "bg-muted-foreground/40",
  CANCELLED_BY_BUSINESS: "bg-muted-foreground/40",
  NO_SHOW: "bg-destructive",
};

const CANCELLED_STATUSES: BookingStatus[] = ["CANCELLED_BY_CUSTOMER", "CANCELLED_BY_BUSINESS"];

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
    isActive &&
    isWithinCancellationWindow(booking.startsAtIso, booking.cancellationPolicyHours, new Date());

  const cutoffCaption =
    isActive && booking.cancellationPolicyHours !== null
      ? cancellable
        ? t("cancellableUntil", {
            date: formatDdMmYyyyHHmm(
              cancellationCutoff(
                booking.startsAtIso,
                booking.cancellationPolicyHours,
              ).toISOString(),
            ),
          })
        : t("cancellationWindowPassed")
      : null;

  async function handleCancel() {
    setCancelling(true);
    try {
      await apiFetch<unknown>(`/bookings/${booking.id}/cancel`, {
        method: "POST",
      });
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

  const cancelled = CANCELLED_STATUSES.includes(booking.status);

  return (
    <div className="relative overflow-hidden rounded-xl border bg-card shadow-xs">
      <span
        aria-hidden
        className={cn("absolute inset-y-0 left-0 w-1", STATUS_RAILS[booking.status])}
      />
      <div className="flex flex-col gap-x-6 gap-y-3 p-4 pl-5 sm:flex-row sm:items-start">
        <div className={cn("shrink-0 sm:w-28", cancelled && "text-muted-foreground line-through")}>
          <p className="tnum text-xs font-medium text-muted-foreground">
            {formatDdMmYyyy(booking.startsAtIso)}
          </p>
          <p className="font-heading tnum text-xl font-semibold tracking-tight">
            {formatHHmm(booking.startsAtIso)}
          </p>
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          {booking.businessSlug ? (
            <Link
              href={`/b/${booking.businessSlug}`}
              className={cn("font-medium hover:underline", cancelled && "line-through")}
            >
              {booking.businessName ?? t("unknownBusiness")}
            </Link>
          ) : (
            <p className={cn("font-medium", cancelled && "line-through")}>
              {booking.businessName ?? t("unknownBusiness")}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            {booking.serviceName ?? t("unknownService")}
          </p>
          {booking.staffName && (
            <p className="text-sm text-muted-foreground">
              {t("staffLabel", { name: booking.staffName })}
            </p>
          )}
          <p className="tnum text-sm text-muted-foreground">
            {t("priceLabel", { price: formatAzn(booking.priceAzn) })}
          </p>
        </div>

        <div className="flex shrink-0 flex-row flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          <span
            className={cn(
              "inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-medium",
              STATUS_COLORS[booking.status],
            )}
          >
            {t(`status.${booking.status}`)}
          </span>

          {isActive && (
            <div className="flex flex-col gap-2 sm:items-end">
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
              {cutoffCaption && (
                <p
                  className={cn(
                    "text-xs sm:text-right",
                    cancellable ? "text-muted-foreground" : "text-destructive",
                  )}
                >
                  {cutoffCaption}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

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
    </div>
  );
}
