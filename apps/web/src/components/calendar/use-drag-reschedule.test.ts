import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useDragReschedule } from "./use-drag-reschedule";

describe("useDragReschedule", () => {
  it("emits the target cell's startsAtIso/staffId on drop, only after the pointer actually moved", () => {
    const onDrop = vi.fn();
    const { result } = renderHook(() => useDragReschedule(onDrop));

    act(() => result.current.startDrag("booking-1"));
    expect(result.current.draggingId).toBe("booking-1");

    // A plain click (pointerdown -> pointerup with no movement) must NOT
    // fire a reschedule -- that's the empty-cell / card click path instead.
    act(() => result.current.dropOn({ dateKey: "2026-07-21", minutes: 600, staffId: "staff-1" }));
    expect(onDrop).not.toHaveBeenCalled();
    expect(result.current.draggingId).toBeNull();
  });

  it("emits reschedule with the correct startsAtIso for the target cell once the pointer moved", () => {
    const onDrop = vi.fn();
    const { result } = renderHook(() => useDragReschedule(onDrop));

    act(() => result.current.startDrag("booking-1"));
    act(() => result.current.markMoved());
    act(() => result.current.dropOn({ dateKey: "2026-07-21", minutes: 600, staffId: "staff-2" }));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith({
      bookingId: "booking-1",
      target: { dateKey: "2026-07-21", minutes: 600, staffId: "staff-2" },
    });
    expect(result.current.draggingId).toBeNull();
  });

  it("dropping on a column with no staff (any-staff column) omits staffId", () => {
    const onDrop = vi.fn();
    const { result } = renderHook(() => useDragReschedule(onDrop));

    act(() => result.current.startDrag("booking-1"));
    act(() => result.current.markMoved());
    act(() => result.current.dropOn({ dateKey: "2026-07-22", minutes: 540 }));

    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith({
      bookingId: "booking-1",
      target: { dateKey: "2026-07-22", minutes: 540 },
    });
  });

  it("cancelDrag clears drag state without emitting", () => {
    const onDrop = vi.fn();
    const { result } = renderHook(() => useDragReschedule(onDrop));

    act(() => result.current.startDrag("booking-1"));
    act(() => result.current.markMoved());
    act(() => result.current.cancelDrag());

    expect(result.current.draggingId).toBeNull();
    act(() => result.current.dropOn({ dateKey: "2026-07-21", minutes: 600 }));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("dropOn is a no-op when nothing is being dragged", () => {
    const onDrop = vi.fn();
    const { result } = renderHook(() => useDragReschedule(onDrop));

    act(() => result.current.dropOn({ dateKey: "2026-07-21", minutes: 600 }));
    expect(onDrop).not.toHaveBeenCalled();
  });
});
