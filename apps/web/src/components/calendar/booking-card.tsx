"use client";

import type { BookingStatus } from "@rezerval/shared";

import { cn } from "@/lib/utils";

import { displayName } from "./adapter";
import { isoToBakuMinutes, minutesToLabel } from "./time";
import type { CalendarBooking } from "./types";

/** Status -> card color, using the semantic status tokens (light+dark values live in globals.css). */
const STATUS_COLORS: Record<BookingStatus, string> = {
  PENDING: "border-status-pending/40 bg-status-pending/15 text-status-pending",
  CONFIRMED: "border-status-confirmed/40 bg-status-confirmed/15 text-status-confirmed",
  COMPLETED: "border-status-completed/40 bg-status-completed/15 text-status-completed",
  NO_SHOW: "border-border bg-muted text-muted-foreground",
  CANCELLED_BY_CUSTOMER: "border-border bg-muted/50 text-muted-foreground line-through",
  CANCELLED_BY_BUSINESS: "border-border bg-muted/50 text-muted-foreground line-through",
};

export function isCancelled(status: BookingStatus): boolean {
  return status === "CANCELLED_BY_CUSTOMER" || status === "CANCELLED_BY_BUSINESS";
}

export interface BookingCardProps {
  booking: CalendarBooking;
  /** 1-based CSS grid-column line the card belongs to. */
  column: number;
  /** 1-based CSS grid-row start/end lines (duration span). */
  gridRowStart: number;
  gridRowEnd: number;
  /** Horizontal lane assignment when overlapping bookings share a column. */
  laneIndex: number;
  laneCount: number;
  dragging: boolean;
  /**
   * True for every *other* card while a drag is in progress. Lets the
   * pointer pass through to the background cell underneath -- otherwise a
   * card sitting on top of the drop target would intercept the
   * `pointerup` instead of the cell, silently swallowing the drop.
   */
  pointerTransparent: boolean;
  onPointerDownCard: (e: React.PointerEvent) => void;
  onClickCard: () => void;
}

/**
 * A booking's card, placed as a CSS grid item directly on the shared
 * day/week grid (`grid-column`/`grid-row`, no absolute positioning) so its
 * row span always lines up with the row ruler regardless of scroll. When
 * bookings overlap within one column, `laneIndex`/`laneCount` narrow the
 * card and offset it horizontally within its column's track.
 */
export function BookingCard({
  booking,
  column,
  gridRowStart,
  gridRowEnd,
  laneIndex,
  laneCount,
  dragging,
  pointerTransparent,
  onPointerDownCard,
  onClickCard,
}: BookingCardProps) {
  const widthPct = 100 / laneCount;

  return (
    <button
      type="button"
      data-testid={`booking-card-${booking.id}`}
      aria-label={`${booking.serviceNameAz} ${displayName(booking)}`}
      className={cn(
        "relative z-10 flex touch-none flex-col overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm outline-none transition-opacity select-none",
        STATUS_COLORS[booking.status],
        dragging && "opacity-50",
        pointerTransparent && "pointer-events-none",
      )}
      style={{
        gridColumn: column,
        gridRow: `${gridRowStart} / ${gridRowEnd}`,
        width: `calc(${widthPct}% - 3px)`,
        marginLeft: `calc(${laneIndex * widthPct}%)`,
      }}
      onPointerDown={onPointerDownCard}
      onClick={onClickCard}
    >
      <span className="font-ledger font-semibold">{minutesToLabel(isoToBakuMinutes(booking.startsAtIso))}</span>
      <span className="truncate font-medium">{booking.serviceNameAz}</span>
      <span className="truncate">{displayName(booking)}</span>
    </button>
  );
}
