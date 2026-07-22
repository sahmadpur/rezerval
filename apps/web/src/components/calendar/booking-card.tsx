"use client";

import type { BookingStatus } from "@rezerval/shared";

import { cn } from "@/lib/utils";

import { displayName, isCancelled } from "./adapter";
import { isoToBakuMinutes, minutesToLabel } from "./time";
import type { CalendarBooking } from "./types";

export { isCancelled };

/**
 * Status -> card treatment (§4.9): card surface with a 3px status left rail
 * plus a whisper of the status tint; cancelled stays stone + line-through.
 * Semantic status token values (light+dark) live in globals.css.
 */
const STATUS_COLORS: Record<BookingStatus, string> = {
  PENDING: "border-l-status-pending bg-status-pending/10 text-foreground",
  CONFIRMED: "border-l-status-confirmed bg-status-confirmed/10 text-foreground",
  COMPLETED: "border-l-status-completed bg-status-completed/10 text-foreground",
  NO_SHOW: "border-l-muted-foreground bg-muted text-muted-foreground",
  CANCELLED_BY_CUSTOMER: "border-l-border bg-muted/50 text-muted-foreground line-through",
  CANCELLED_BY_BUSINESS: "border-l-border bg-muted/50 text-muted-foreground line-through",
};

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
        "relative z-10 flex touch-none flex-col overflow-hidden rounded-md border border-border/70 bg-card border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-xs outline-none transition-opacity select-none focus-visible:ring-2 focus-visible:ring-ring/50",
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
      <span className="tnum font-heading font-medium">{minutesToLabel(isoToBakuMinutes(booking.startsAtIso))}</span>
      <span className="truncate font-medium">{booking.serviceNameAz}</span>
      <span className="truncate">{displayName(booking)}</span>
    </button>
  );
}
