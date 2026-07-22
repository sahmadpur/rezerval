"use client";

import type { BookingStatus } from "@rezerval/shared";

import { cn } from "@/lib/utils";

import { displayName } from "./adapter";
import { isoToBakuMinutes, minutesToLabel } from "./time";
import type { CalendarBooking } from "./types";

/** Status -> card color, following `billing/status-badge.tsx`'s color-map convention. */
const STATUS_COLORS: Record<BookingStatus, string> = {
  PENDING:
    "border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100",
  CONFIRMED:
    "border-blue-300 bg-blue-100 text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100",
  COMPLETED:
    "border-green-300 bg-green-100 text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100",
  NO_SHOW:
    "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  CANCELLED_BY_CUSTOMER:
    "border-zinc-300 bg-zinc-50 text-zinc-500 line-through dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500",
  CANCELLED_BY_BUSINESS:
    "border-zinc-300 bg-zinc-50 text-zinc-500 line-through dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500",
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
      <span className="font-semibold">{minutesToLabel(isoToBakuMinutes(booking.startsAtIso))}</span>
      <span className="truncate font-medium">{booking.serviceNameAz}</span>
      <span className="truncate">{displayName(booking)}</span>
    </button>
  );
}
