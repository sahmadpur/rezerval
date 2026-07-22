"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatAzn } from "@/lib/format";

import { displayName, displayPhone } from "./adapter";
import { legalActions } from "./actions";
import { isoToBakuMinutes, minutesToLabel } from "./time";
import type { CalendarBooking } from "./types";

export interface ActionSheetProps {
  booking: CalendarBooking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Injectable for deterministic tests; defaults to the real clock. */
  now?: Date;
  busy: boolean;
  onConfirm: (booking: CalendarBooking) => void;
  onCancel: (booking: CalendarBooking) => void;
  onComplete: (booking: CalendarBooking) => void;
  onNoShow: (booking: CalendarBooking) => void;
  /** "Reschedule" is a hint, not a direct action -- the actual move happens by dragging the card. */
  onReschedule: (booking: CalendarBooking) => void;
}

/**
 * Click-a-card action sheet: booking details plus only the legally-valid
 * status transitions for its current status/time (`legalActions`). No
 * illegal action ever renders -- there is no "always show, disable if
 * illegal" fallback here, since the brief specifies buttons should not be
 * offered at all outside their legal window.
 */
export function ActionSheet({
  booking,
  open,
  onOpenChange,
  now,
  busy,
  onConfirm,
  onCancel,
  onComplete,
  onNoShow,
  onReschedule,
}: ActionSheetProps) {
  const t = useTranslations("business.calendar.actionSheet");
  const tStatus = useTranslations("business.calendar.status");

  const actions = booking ? legalActions(booking.status, booking.startsAtIso, now) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>

        {booking && (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("serviceLabel")}</span>
              <span className="font-medium">{booking.serviceNameAz}</span>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("timeLabel")}</span>
              <span className="tnum font-heading font-medium">{minutesToLabel(isoToBakuMinutes(booking.startsAtIso))}</span>
            </div>

            {displayName(booking) && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("customerLabel")}</span>
                <span>{displayName(booking)}</span>
              </div>
            )}

            {displayPhone(booking) && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("phoneLabel")}</span>
                <span>{displayPhone(booking)}</span>
              </div>
            )}

            {booking.staffName && (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">{t("staffLabel")}</span>
                <span>{booking.staffName}</span>
              </div>
            )}

            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">{t("priceLabel")}</span>
              <span className="tnum font-medium">{formatAzn(booking.priceAzn)}</span>
            </div>

            <span className="w-fit rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
              {tStatus(booking.status)}
            </span>

            {actions.length === 0 && (
              <p className="text-xs text-muted-foreground">{t("close")}</p>
            )}

            {actions.includes("reschedule") && (
              <p className="text-xs text-muted-foreground">{t("rescheduleHint")}</p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {actions.includes("confirm") && (
                <Button disabled={busy} onClick={() => onConfirm(booking)}>
                  {t("confirm")}
                </Button>
              )}
              {actions.includes("complete") && (
                <Button disabled={busy} onClick={() => onComplete(booking)}>
                  {t("complete")}
                </Button>
              )}
              {actions.includes("noShow") && (
                <Button disabled={busy} variant="outline" onClick={() => onNoShow(booking)}>
                  {t("noShow")}
                </Button>
              )}
              {actions.includes("reschedule") && (
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => {
                    onReschedule(booking);
                    onOpenChange(false);
                  }}
                >
                  {t("reschedule")}
                </Button>
              )}
              {actions.includes("cancel") && (
                <Button disabled={busy} variant="destructive" onClick={() => onCancel(booking)}>
                  {t("cancel")}
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
