"use client";

import { useTranslations } from "next-intl";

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

import { formatDdMmYyyy } from "@/lib/format";

import { bakuMidnightUtc, minutesToLabel } from "./time";
import type { CalendarBooking, CalendarCellTarget } from "./types";

export interface PendingReschedule {
  booking: CalendarBooking;
  target: CalendarCellTarget;
}

export interface RescheduleConfirmDialogProps {
  pending: PendingReschedule | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirms a drag-drop before firing `POST /bookings/:id/reschedule`. */
export function RescheduleConfirmDialog({
  pending,
  busy,
  onConfirm,
  onCancel,
}: RescheduleConfirmDialogProps) {
  const t = useTranslations("business.calendar.rescheduleConfirm");

  return (
    <AlertDialog open={!!pending} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          {pending && (
            <AlertDialogDescription>
              {t("description", {
                service: pending.booking.serviceNameAz,
                time: `${formatDdMmYyyy(bakuMidnightUtc(pending.target.dateKey).toISOString())} ${minutesToLabel(pending.target.minutes)}`,
              })}
            </AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          {/* No `onClick` here: `AlertDialogCancel` is itself a Close trigger, so
              the dialog's own `onOpenChange` below already routes this to `onCancel`. */}
          <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={onConfirm}>
            {t("confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
