import { useCallback, useRef, useState } from "react";

import type { CalendarCellTarget } from "./types";

export interface DragRescheduleResult {
  bookingId: string;
  target: CalendarCellTarget;
}

interface DragState {
  bookingId: string;
  moved: boolean;
}

/**
 * Pointer-based drag-to-reschedule state machine, shared by day/week grids.
 *
 * A card's `onPointerDown` calls `startDrag(bookingId)`. Since the card
 * doesn't call `setPointerCapture`, subsequent native `pointermove`/
 * `pointerup` events target whatever grid cell is currently under the
 * pointer (standard browser behavior) -- each cell wires its
 * `onPointerMove`/`onPointerEnter` to `markMoved()` and its `onPointerUp`
 * to `dropOn(cell)`.
 *
 * `moved` distinguishes an actual drag from a plain click: a pointerdown
 * immediately followed by pointerup on the same element (no intervening
 * cell pointermove) never calls `onDrop` -- that's the click path
 * (open the action sheet / walk-in dialog) handled separately by the
 * card/cell's own `onClick`.
 */
export function useDragReschedule(onDrop: (result: DragRescheduleResult) => void) {
  const dragRef = useRef<DragState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const startDrag = useCallback((bookingId: string) => {
    dragRef.current = { bookingId, moved: false };
    setDraggingId(bookingId);
  }, []);

  const markMoved = useCallback(() => {
    if (dragRef.current) dragRef.current.moved = true;
  }, []);

  const dropOn = useCallback(
    (target: CalendarCellTarget) => {
      const current = dragRef.current;
      if (!current) return;
      dragRef.current = null;
      setDraggingId(null);
      if (current.moved) {
        onDrop({ bookingId: current.bookingId, target });
      }
    },
    [onDrop],
  );

  const cancelDrag = useCallback(() => {
    dragRef.current = null;
    setDraggingId(null);
  }, []);

  return { draggingId, startDrag, markMoved, dropOn, cancelDrag };
}
