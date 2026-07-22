"use client";

import { addDays } from "date-fns";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";

import { adaptBooking } from "./adapter";
import { formatDdMm, formatHHmm, toBakuDateString } from "./format";
import type { DisplayBooking } from "./types";

const DAY_STRIP_LENGTH = 14;

/**
 * Local response shape for `GET /public/businesses/:slug/slots` (mirrors
 * `AvailabilitySlotDto`/`SlotsResponse` in `apps/api/src/bookings/bookings.service.ts`,
 * which are not exported from `@rezerval/shared`). Built as a minimal,
 * self-contained slot picker for this task -- deliberately not importing
 * any component from the public booking flow (owned by a parallel task).
 */
interface AvailabilitySlot {
  startsAtIso: string;
  endsAtIso: string;
  staffId?: string;
}

function isSlotsArray(body: unknown): body is AvailabilitySlot[] {
  return Array.isArray(body);
}

export interface RescheduleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: DisplayBooking;
  /** Required (non-null) -- `AppointmentCard` only mounts this dialog once a slug is known. */
  businessSlug: string;
  onRescheduled: (updated: DisplayBooking) => void;
}

export function RescheduleDialog({
  open,
  onOpenChange,
  booking,
  businessSlug,
  onRescheduled,
}: RescheduleDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && (
          <RescheduleDialogBody
            booking={booking}
            businessSlug={businessSlug}
            onRescheduled={onRescheduled}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface BodyProps {
  booking: DisplayBooking;
  businessSlug: string;
  onRescheduled: (updated: DisplayBooking) => void;
  onClose: () => void;
}

function RescheduleDialogBody({ booking, businessSlug, onRescheduled, onClose }: BodyProps) {
  const t = useTranslations("appointments.reschedule");
  const tCommon = useTranslations("common");

  const dateStrip = useMemo(
    () => Array.from({ length: DAY_STRIP_LENGTH }, (_, i) => addDays(new Date(), i)),
    [],
  );

  const [selectedDate, setSelectedDate] = useState<Date>(dateStrip[0]);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [alternatives, setAlternatives] = useState<AvailabilitySlot[] | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  /**
   * Resetting `alternatives`/`selectedSlot`/`loadingSlots` lives in this
   * event handler (not synchronously at the top of the effect below) so the
   * effect body only ever calls `setState` from within the fetch's
   * `.then`/`.catch` callbacks -- avoids cascading renders from setting
   * state synchronously inside an effect.
   */
  function handleSelectDate(date: Date) {
    setSelectedDate(date);
    setLoadingSlots(true);
    setAlternatives(null);
    setSelectedSlot(null);
  }

  useEffect(() => {
    let cancelled = false;

    const query = new URLSearchParams({
      serviceId: booking.serviceId,
      date: toBakuDateString(selectedDate),
    });
    if (booking.staffId) query.set("staffId", booking.staffId);

    apiFetch<unknown>(`/public/businesses/${businessSlug}/slots?${query}`)
      .then((res) => {
        if (cancelled) return;
        setSlots(isSlotsArray(res) ? res : []);
        setLoadingSlots(false);
      })
      .catch(() => {
        if (cancelled) return;
        setSlots([]);
        setLoadingSlots(false);
        toast.error(t("loadSlotsError"));
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, businessSlug, booking.serviceId, booking.staffId]);

  async function handleConfirm() {
    if (!selectedSlot) return;
    setSubmitting(true);
    try {
      const updated = await apiFetch<Record<string, unknown>>(
        `/bookings/${booking.id}/reschedule`,
        {
          method: "POST",
          body: JSON.stringify({
            startsAtIso: selectedSlot.startsAtIso,
            ...(selectedSlot.staffId ? { staffId: selectedSlot.staffId } : {}),
          }),
        },
      );
      toast.success(t("successToast"));
      onRescheduled(adaptBooking(updated));
    } catch (err) {
      if (err instanceof ApiError && err.error === "SLOT_TAKEN") {
        const details = err.details as { alternatives?: AvailabilitySlot[] } | undefined;
        setAlternatives(details?.alternatives ?? []);
        setSelectedSlot(null);
        toast.error(t("slotTakenError"));
      } else if (err instanceof ApiError && err.error === "POLICY_WINDOW") {
        toast.error(t("policyWindowError"));
      } else {
        toast.error(err instanceof ApiError ? err.message : t("loadSlotsError"));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const displaySlots = alternatives ?? slots;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription>{t("description")}</DialogDescription>
      </DialogHeader>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {dateStrip.map((date) => {
          const isSelected = toBakuDateString(date) === toBakuDateString(selectedDate);
          return (
            <button
              key={date.toISOString()}
              type="button"
              onClick={() => handleSelectDate(date)}
              aria-pressed={isSelected}
              className={cn(
                "flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg border text-xs transition-colors",
                isSelected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:bg-muted",
              )}
            >
              <span className="font-heading tnum font-medium">
                {formatDdMm(date.toISOString())}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2">
        {alternatives && <p className="text-sm font-medium">{t("alternativesTitle")}</p>}
        {loadingSlots ? (
          <p className="text-sm text-muted-foreground">{t("loadingSlots")}</p>
        ) : displaySlots.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noSlots")}</p>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {displaySlots.map((slot) => (
              <Button
                key={slot.startsAtIso}
                type="button"
                size="sm"
                variant={selectedSlot?.startsAtIso === slot.startsAtIso ? "default" : "outline"}
                onClick={() => setSelectedSlot(slot)}
              >
                <span className="tnum font-medium">{formatHHmm(slot.startsAtIso)}</span>
              </Button>
            ))}
          </div>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={submitting}>
          {tCommon("cancel")}
        </Button>
        <Button onClick={handleConfirm} disabled={submitting || !selectedSlot}>
          {t("confirm")}
        </Button>
      </DialogFooter>
    </>
  );
}
