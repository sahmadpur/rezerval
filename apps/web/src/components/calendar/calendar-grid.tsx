"use client";

import type { DayBounds } from "./adapter";
import { BookingCard, isCancelled } from "./booking-card";
import { bookingRowSpan, rowCount } from "./grid";
import { assignLanes } from "./layout";
import { isoToBakuMinutes, minutesToLabel, ROW_MINUTES } from "./time";
import type { CalendarBooking, CalendarCellTarget, CalendarColumn } from "./types";

const ROW_HEIGHT_PX = 18;

export interface CalendarGridProps {
  columns: CalendarColumn[];
  bounds: DayBounds;
  /** Bookings grouped by `column.key`; the caller (day/week view) decides the grouping rule. */
  bookingsByColumn: Map<string, CalendarBooking[]>;
  showCancelled: boolean;
  draggingBookingId: string | null;
  onStartDrag: (bookingId: string) => void;
  onMarkMoved: () => void;
  onDropOnCell: (target: CalendarCellTarget) => void;
  onCancelDrag: () => void;
  onCellClick: (target: CalendarCellTarget) => void;
  onCardClick: (booking: CalendarBooking) => void;
}

/**
 * The shared day/week grid renderer: a CSS grid with a time gutter, one
 * column per `columns` entry, and 15-minute rows spanning `bounds`. Empty
 * cells open the walk-in dialog on click; booking cards open the action
 * sheet on click, or drive `useDragReschedule` (owned by the caller) via
 * pointer events for drag-to-reschedule.
 */
export function CalendarGrid({
  columns,
  bounds,
  bookingsByColumn,
  showCancelled,
  draggingBookingId,
  onStartDrag,
  onMarkMoved,
  onDropOnCell,
  onCancelDrag,
  onCellClick,
  onCardClick,
}: CalendarGridProps) {
  const rows = rowCount(bounds);
  const rowMinutes: number[] = [];
  for (let i = 0; i < rows; i++) rowMinutes.push(bounds.startMin + i * ROW_MINUTES);

  return (
    <div
      role="grid"
      className="relative grid overflow-x-auto"
      style={{
        gridTemplateColumns: `56px repeat(${columns.length}, minmax(120px, 1fr))`,
        gridTemplateRows: `auto repeat(${rows}, ${ROW_HEIGHT_PX}px)`,
      }}
      onPointerUp={onCancelDrag}
      onPointerLeave={() => draggingBookingId && onCancelDrag()}
    >
      {/* Header row */}
      <div className="sticky top-0 z-20 border-b border-border bg-background" style={{ gridColumn: 1, gridRow: 1 }} />
      {columns.map((column, colIndex) => (
        <div
          key={`header-${column.key}`}
          className="sticky top-0 z-20 truncate border-b border-border bg-background px-2 py-1.5 text-center text-xs font-medium"
          style={{ gridColumn: colIndex + 2, gridRow: 1 }}
        >
          {column.label}
        </div>
      ))}

      {/* Time gutter */}
      {rowMinutes.map((minutes, rowIndex) => (
        <div
          key={`time-${minutes}`}
          className="font-ledger border-r border-border pr-1.5 text-right text-[10px] text-muted-foreground"
          style={{ gridColumn: 1, gridRow: rowIndex + 2 }}
        >
          {minutes % 60 === 0 ? minutesToLabel(minutes) : ""}
        </div>
      ))}

      {/* Background cells */}
      {columns.map((column, colIndex) =>
        rowMinutes.map((minutes, rowIndex) => {
          const cellTarget: CalendarCellTarget = {
            dateKey: column.dateKey,
            minutes,
            ...(column.staffId ? { staffId: column.staffId } : {}),
          };
          return (
            <div
              key={`cell-${column.key}-${minutes}`}
              data-testid={`cell-${column.key}-${minutes}`}
              className="border-b border-r border-border/50 hover:bg-muted/40"
              style={{ gridColumn: colIndex + 2, gridRow: rowIndex + 2 }}
              onClick={() => onCellClick(cellTarget)}
              onPointerEnter={() => draggingBookingId && onMarkMoved()}
              onPointerMove={() => draggingBookingId && onMarkMoved()}
              onPointerUp={(e) => {
                if (!draggingBookingId) return;
                e.stopPropagation();
                onDropOnCell(cellTarget);
              }}
            />
          );
        }),
      )}

      {/* Booking cards */}
      {columns.map((column, colIndex) => {
        const columnBookings = (bookingsByColumn.get(column.key) ?? []).filter(
          (b) => showCancelled || !isCancelled(b.status),
        );
        const lanes = assignLanes(columnBookings);
        return lanes.map(({ booking, laneIndex, laneCount }) => {
          const startMinutes = isoToBakuMinutes(booking.startsAtIso);
          const endMinutes = startMinutes + Math.max(15, (new Date(booking.endsAtIso).getTime() - new Date(booking.startsAtIso).getTime()) / 60000);
          const { gridRowStart, gridRowEnd } = bookingRowSpan(startMinutes, endMinutes, bounds);
          return (
            <BookingCard
              key={booking.id}
              booking={booking}
              column={colIndex + 2}
              gridRowStart={gridRowStart + 1}
              gridRowEnd={gridRowEnd + 1}
              laneIndex={laneIndex}
              laneCount={laneCount}
              dragging={draggingBookingId === booking.id}
              pointerTransparent={!!draggingBookingId && draggingBookingId !== booking.id}
              onPointerDownCard={(e) => {
                e.stopPropagation();
                onStartDrag(booking.id);
              }}
              onClickCard={() => onCardClick(booking)}
            />
          );
        });
      })}
    </div>
  );
}
