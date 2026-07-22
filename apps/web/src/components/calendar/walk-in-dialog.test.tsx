import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { WalkInDialog } from "./walk-in-dialog";
import type { CalendarCellTarget, CalendarService, CalendarStaff } from "./types";

const services: CalendarService[] = [
  { id: "svc1", nameAz: "Saç kəsimi", durationMin: 30, priceAzn: 20, isActive: true },
];
const staff: CalendarStaff[] = [{ id: "staff1", name: "Vali", isActive: true, serviceIds: ["svc1"] }];

const target: CalendarCellTarget = { dateKey: "2026-07-21", minutes: 600 };

function renderDialog(onSubmit = vi.fn()) {
  const utils = render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <WalkInDialog
        open
        onOpenChange={vi.fn()}
        target={target}
        services={services}
        staff={staff}
        submitting={false}
        onSubmit={onSubmit}
      />
    </NextIntlClientProvider>,
  );
  return { ...utils, onSubmit };
}

const t = messages.common;

describe("WalkInDialog phone validation", () => {
  it("blocks submit and shows an error when the phone is too short", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();

    await user.type(screen.getByLabelText(messages.business.calendar.walkIn.nameLabel), "Aygün");
    await user.type(screen.getByLabelText(messages.business.calendar.walkIn.phoneLabel), "5012345"); // 7 digits, needs 9
    await user.click(screen.getByRole("button", { name: messages.business.calendar.walkIn.submit }));

    expect(await screen.findByText(t.invalidPhone)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("blocks submit when the phone is empty", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();

    await user.type(screen.getByLabelText(messages.business.calendar.walkIn.nameLabel), "Aygün");
    await user.click(screen.getByRole("button", { name: messages.business.calendar.walkIn.submit }));

    expect(await screen.findByText(t.invalidPhone)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits with a valid +994 phone and correct payload shape", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog();

    await user.type(screen.getByLabelText(messages.business.calendar.walkIn.nameLabel), "Aygün");
    await user.type(screen.getByLabelText(messages.business.calendar.walkIn.phoneLabel), "501234567");
    await user.click(screen.getByRole("button", { name: messages.business.calendar.walkIn.submit }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0][0];
    expect(payload).toMatchObject({
      serviceId: "svc1",
      walkInName: "Aygün",
      walkInPhone: "+994501234567",
      startsAtIso: expect.any(String),
    });
  });
});
