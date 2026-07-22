"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ShellActions } from "@/components/layout/shell-actions";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { formatDdMmYyyy } from "@/lib/format";

import { ActionSheet } from "./action-sheet";
import {
  cancelBooking,
  completeBooking,
  confirmBooking,
  createWalkIn,
  fetchCalendarBookings,
  noShowBooking,
  rescheduleBooking,
  type WalkInPayload,
} from "./api";
import type { DayBounds } from "./adapter";
import { CalendarToolbar, type CalendarView } from "./calendar-toolbar";
import { DayView } from "./day-view";
import {
  RescheduleConfirmDialog,
  type PendingReschedule,
} from "./reschedule-confirm-dialog";
import {
  addBakuDays,
  bakuMidnightUtc,
  cellToIso,
  isoToBakuMinutes,
  snapToRow,
  startOfBakuWeek,
  todayBakuDateKey,
} from "./time";
import type { CalendarBooking, CalendarCellTarget, CalendarService, CalendarStaff } from "./types";
import { useDragReschedule } from "./use-drag-reschedule";
import { WalkInDialog } from "./walk-in-dialog";
import { WeekView } from "./week-view";

export interface CalendarShellProps {
  services: CalendarService[];
  staff: CalendarStaff[];
  dayBounds: DayBounds;
}

function friendlyErrorMessage(err: unknown, conflictMessage: string, genericMessage: string): string {
  if (err instanceof ApiError) {
    if (err.error === "SLOT_TAKEN") return conflictMessage;
    return err.message || genericMessage;
  }
  return genericMessage;
}

export function CalendarShell({ services, staff, dayBounds }: CalendarShellProps) {
  const t = useTranslations("business.calendar");
  const tCommon = useTranslations("common");
  const tReschedule = useTranslations("business.calendar.rescheduleConfirm");
  const tWalkIn = useTranslations("business.calendar.walkIn");
  const tActionSheet = useTranslations("business.calendar.actionSheet");

  const [view, setView] = useState<CalendarView>("day");
  const [dateKey, setDateKey] = useState(() => todayBakuDateKey());
  const [bookings, setBookings] = useState<CalendarBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCancelled, setShowCancelled] = useState(false);

  const [selectedBooking, setSelectedBooking] = useState<CalendarBooking | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [walkInTarget, setWalkInTarget] = useState<CalendarCellTarget | null>(null);
  const [walkInBusy, setWalkInBusy] = useState(false);

  const [pendingReschedule, setPendingReschedule] = useState<PendingReschedule | null>(null);
  const [rescheduleBusy, setRescheduleBusy] = useState(false);

  const rangeFrom =
    view === "day" ? bakuMidnightUtc(dateKey) : bakuMidnightUtc(startOfBakuWeek(dateKey));
  const rangeTo =
    view === "day"
      ? bakuMidnightUtc(addBakuDays(dateKey, 1))
      : bakuMidnightUtc(addBakuDays(startOfBakuWeek(dateKey), 7));

  // `setLoading(true)` deliberately happens in the *event handlers* below
  // (`handlePrev`/`handleNext`/`handleToday`/view toggle), not synchronously
  // here -- this effect only ever resolves state from a promise callback
  // (subscribing to the fetch's outcome), per the "effects synchronize with
  // external systems" rule. The initial mount's loading state comes from
  // `useState(true)`'s initial value instead.
  useEffect(() => {
    let cancelled = false;
    fetchCalendarBookings(rangeFrom, rangeTo)
      .then((result) => {
        if (cancelled) return;
        setBookings(result);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        toast.error(t("loadError"));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeFrom.getTime(), rangeTo.getTime()]);

  const dragReschedule = useDragReschedule((result) => {
    const booking = bookings.find((b) => b.id === result.bookingId);
    if (!booking) return;
    setPendingReschedule({ booking, target: result.target });
  });

  function handleViewChange(next: CalendarView) {
    setLoading(true);
    setView(next);
  }
  function handlePrev() {
    setLoading(true);
    setDateKey((current) => addBakuDays(current, view === "day" ? -1 : -7));
  }
  function handleNext() {
    setLoading(true);
    setDateKey((current) => addBakuDays(current, view === "day" ? 1 : 7));
  }
  function handleToday() {
    setLoading(true);
    setDateKey(todayBakuDateKey());
  }

  const rangeLabel =
    view === "day"
      ? formatDdMmYyyy(bakuMidnightUtc(dateKey).toISOString())
      : `${formatDdMmYyyy(bakuMidnightUtc(startOfBakuWeek(dateKey)).toISOString())} – ${formatDdMmYyyy(
          bakuMidnightUtc(addBakuDays(startOfBakuWeek(dateKey), 6)).toISOString(),
        )}`;

  // --- Action sheet: confirm/cancel/complete/no-show, optimistic with rollback ---

  async function applyStatusAction(
    booking: CalendarBooking,
    action: (id: string) => Promise<CalendarBooking>,
    optimisticStatus: CalendarBooking["status"],
    successMessage: string,
  ) {
    const previous = bookings;
    setBookings((current) =>
      current.map((b) => (b.id === booking.id ? { ...b, status: optimisticStatus } : b)),
    );
    setActionBusy(true);
    try {
      const updated = await action(booking.id);
      setBookings((current) => current.map((b) => (b.id === booking.id ? updated : b)));
      toast.success(successMessage);
      setSelectedBooking(null);
    } catch (err) {
      setBookings(previous);
      toast.error(friendlyErrorMessage(err, tCommon("genericError"), tCommon("genericError")));
    } finally {
      setActionBusy(false);
    }
  }

  const handleConfirm = (booking: CalendarBooking) =>
    applyStatusAction(booking, confirmBooking, "CONFIRMED", tActionSheet("confirmedToast"));
  // Always the owner's own action from this screen -- `CANCELLED_BY_BUSINESS`
  // regardless of whether the booking was customer- or walk-in-originated.
  const handleCancel = (booking: CalendarBooking) =>
    applyStatusAction(booking, cancelBooking, "CANCELLED_BY_BUSINESS", tActionSheet("cancelledToast"));
  const handleComplete = (booking: CalendarBooking) =>
    applyStatusAction(booking, completeBooking, "COMPLETED", tActionSheet("completedToast"));
  const handleNoShow = (booking: CalendarBooking) =>
    applyStatusAction(booking, noShowBooking, "NO_SHOW", tActionSheet("noShowToast"));

  // --- Drag-to-reschedule: confirm dialog, then optimistic move with rollback ---

  function confirmReschedule() {
    if (!pendingReschedule) return;
    const { booking, target } = pendingReschedule;
    const previous = bookings;
    const durationMs = new Date(booking.endsAtIso).getTime() - new Date(booking.startsAtIso).getTime();
    const newStart = new Date(cellToIso(target.dateKey, target.minutes));
    const optimistic: CalendarBooking = {
      ...booking,
      startsAtIso: newStart.toISOString(),
      endsAtIso: new Date(newStart.getTime() + durationMs).toISOString(),
      staffId: target.staffId ?? booking.staffId,
    };
    setBookings((current) => current.map((b) => (b.id === booking.id ? optimistic : b)));
    setRescheduleBusy(true);

    rescheduleBooking(booking.id, {
      startsAtIso: optimistic.startsAtIso,
      ...(target.staffId ? { staffId: target.staffId } : {}),
    })
      .then((updated) => {
        setBookings((current) => current.map((b) => (b.id === booking.id ? updated : b)));
        toast.success(tReschedule("successToast"));
      })
      .catch((err: unknown) => {
        setBookings(previous);
        toast.error(friendlyErrorMessage(err, tReschedule("conflictError"), tCommon("genericError")));
      })
      .finally(() => {
        setRescheduleBusy(false);
        setPendingReschedule(null);
      });
  }

  function cancelReschedule() {
    dragReschedule.cancelDrag();
    setPendingReschedule(null);
  }

  // --- Walk-in dialog ---

  /**
   * Topbar walk-in CTA (§4.9): opens the same dialog as clicking an empty
   * cell, targeting the viewed date -- snapped to the current time when
   * that date is today, the day's opening row otherwise.
   */
  function handleWalkInCta() {
    const minutes =
      dateKey === todayBakuDateKey()
        ? snapToRow(
            isoToBakuMinutes(new Date().toISOString()),
            dayBounds.startMin,
            dayBounds.endMin,
          )
        : dayBounds.startMin;
    setWalkInTarget({ dateKey, minutes });
  }

  async function handleWalkInSubmit(payload: WalkInPayload) {
    setWalkInBusy(true);
    try {
      const created = await createWalkIn(payload);
      setBookings((current) => [...current, created]);
      toast.success(tWalkIn("successToast"));
      setWalkInTarget(null);
    } catch (err) {
      toast.error(friendlyErrorMessage(err, tWalkIn("conflictError"), tCommon("genericError")));
    } finally {
      setWalkInBusy(false);
    }
  }

  const gridProps = {
    bounds: dayBounds,
    showCancelled,
    draggingBookingId: dragReschedule.draggingId,
    onStartDrag: dragReschedule.startDrag,
    onMarkMoved: dragReschedule.markMoved,
    onDropOnCell: dragReschedule.dropOn,
    onCancelDrag: dragReschedule.cancelDrag,
    onCellClick: (target: CalendarCellTarget) => setWalkInTarget(target),
    onCardClick: (booking: CalendarBooking) => setSelectedBooking(booking),
  };

  return (
    <div className="flex flex-col gap-4">
      <ShellActions>
        <Button size="sm" onClick={handleWalkInCta}>
          <Plus className="size-4" aria-hidden />
          {t("walkInCta")}
        </Button>
      </ShellActions>

      {/* The shell topbar already displays this title — keep the h1 for a11y/e2e. */}
      <h1 className="sr-only">{t("title")}</h1>

      <CalendarToolbar
        view={view}
        onViewChange={handleViewChange}
        rangeLabel={rangeLabel}
        onPrev={handlePrev}
        onNext={handleNext}
        onToday={handleToday}
        showCancelled={showCancelled}
        onShowCancelledChange={setShowCancelled}
      />

      <div className="overflow-x-auto rounded-lg border border-border">
        {loading ? (
          <p className="p-6 text-sm text-muted-foreground">{tCommon("loading")}</p>
        ) : view === "day" ? (
          <DayView dateKey={dateKey} staff={staff} bookings={bookings} {...gridProps} />
        ) : (
          <WeekView weekStartDateKey={startOfBakuWeek(dateKey)} bookings={bookings} {...gridProps} />
        )}
      </div>

      <ActionSheet
        booking={selectedBooking}
        open={!!selectedBooking}
        onOpenChange={(open) => !open && setSelectedBooking(null)}
        busy={actionBusy}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
        onComplete={handleComplete}
        onNoShow={handleNoShow}
        onReschedule={() => {
          // No direct action: closes the sheet, the user drags the card next.
        }}
      />

      <WalkInDialog
        open={!!walkInTarget}
        onOpenChange={(open) => !open && setWalkInTarget(null)}
        target={walkInTarget}
        services={services}
        staff={staff}
        submitting={walkInBusy}
        onSubmit={handleWalkInSubmit}
      />

      <RescheduleConfirmDialog
        pending={pendingReschedule}
        busy={rescheduleBusy}
        onConfirm={confirmReschedule}
        onCancel={cancelReschedule}
      />
    </div>
  );
}
