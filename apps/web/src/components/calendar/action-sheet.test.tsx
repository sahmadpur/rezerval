import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { ActionSheet } from "./action-sheet";
import type { CalendarBooking } from "./types";

const NOW = new Date("2026-07-21T10:00:00.000Z");
const FUTURE = "2026-07-21T12:00:00.000Z";
const PAST = "2026-07-21T08:00:00.000Z";

function booking(overrides: Partial<CalendarBooking>): CalendarBooking {
  return {
    id: "b1",
    serviceId: "svc1",
    staffId: null,
    startsAtIso: FUTURE,
    endsAtIso: FUTURE,
    status: "PENDING",
    priceAzn: 25,
    serviceNameAz: "Saç kəsimi",
    staffName: null,
    customerName: "Aygün",
    customerPhone: "+994501234567",
    walkInName: null,
    walkInPhone: null,
    ...overrides,
  };
}

function renderSheet(b: CalendarBooking) {
  return render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <ActionSheet
        booking={b}
        open
        now={NOW}
        busy={false}
        onOpenChange={vi.fn()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
        onComplete={vi.fn()}
        onNoShow={vi.fn()}
        onReschedule={vi.fn()}
      />
    </NextIntlClientProvider>,
  );
}

const t = messages.business.calendar.actionSheet;

describe("ActionSheet legal actions per status", () => {
  it("PENDING offers only confirm and cancel", () => {
    renderSheet(booking({ status: "PENDING", startsAtIso: FUTURE }));

    expect(screen.getByRole("button", { name: t.confirm })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.cancel })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.complete })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.noShow })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.reschedule })).not.toBeInTheDocument();
  });

  it("CONFIRMED before start offers only cancel and reschedule", () => {
    renderSheet(booking({ status: "CONFIRMED", startsAtIso: FUTURE }));

    expect(screen.getByRole("button", { name: t.cancel })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.reschedule })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.confirm })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.complete })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.noShow })).not.toBeInTheDocument();
  });

  it("CONFIRMED after start offers only complete and no-show", () => {
    renderSheet(booking({ status: "CONFIRMED", startsAtIso: PAST }));

    expect(screen.getByRole("button", { name: t.complete })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.noShow })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.cancel })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.reschedule })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.confirm })).not.toBeInTheDocument();
  });

  it("COMPLETED (terminal) offers no actions, details only", () => {
    renderSheet(booking({ status: "COMPLETED", startsAtIso: PAST }));

    expect(screen.queryByRole("button", { name: t.confirm })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.cancel })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.complete })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.noShow })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.reschedule })).not.toBeInTheDocument();
    expect(screen.getByText("Saç kəsimi")).toBeInTheDocument();
  });

  it("NO_SHOW (terminal) offers no actions", () => {
    renderSheet(booking({ status: "NO_SHOW", startsAtIso: PAST }));
    expect(screen.queryByRole("button", { name: t.complete })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.cancel })).not.toBeInTheDocument();
  });

  it("CANCELLED_BY_CUSTOMER (terminal) offers no actions", () => {
    renderSheet(booking({ status: "CANCELLED_BY_CUSTOMER", startsAtIso: FUTURE }));
    expect(screen.queryByRole("button", { name: t.cancel })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.reschedule })).not.toBeInTheDocument();
  });

  it("CANCELLED_BY_BUSINESS (terminal) offers no actions", () => {
    renderSheet(booking({ status: "CANCELLED_BY_BUSINESS", startsAtIso: FUTURE }));
    expect(screen.queryByRole("button", { name: t.cancel })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.reschedule })).not.toBeInTheDocument();
  });
});
