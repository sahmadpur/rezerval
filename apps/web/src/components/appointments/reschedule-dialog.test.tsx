import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { RescheduleDialog } from "./reschedule-dialog";
import type { DisplayBooking } from "./types";

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const booking: DisplayBooking = {
  id: "bkg_1",
  businessId: "biz_1",
  businessName: "Barber Studio",
  businessSlug: "barber-studio",
  serviceId: "svc_1",
  serviceName: "Haircut",
  staffId: null,
  staffName: null,
  startsAtIso: "2026-08-01T10:00:00.000Z",
  endsAtIso: "2026-08-01T10:30:00.000Z",
  status: "CONFIRMED",
  priceAzn: 20,
  cancellationPolicyHours: 2,
};

function renderDialog(onRescheduled = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <RescheduleDialog
        open
        onOpenChange={vi.fn()}
        booking={booking}
        businessSlug="barber-studio"
        onRescheduled={onRescheduled}
      />
    </NextIntlClientProvider>,
  );
  return { onRescheduled };
}

describe("RescheduleDialog", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("posts the picked slot to POST /bookings/:id/reschedule", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/slots")) {
        return Promise.resolve(
          jsonResponse(200, [
            { startsAtIso: "2026-08-05T11:00:00.000Z", endsAtIso: "2026-08-05T11:30:00.000Z" },
          ]),
        );
      }
      if (url.includes("/reschedule")) {
        return Promise.resolve(
          jsonResponse(200, {
            id: "bkg_2",
            businessId: "biz_1",
            serviceId: "svc_1",
            staffId: null,
            startsAtIso: "2026-08-05T11:00:00.000Z",
            endsAtIso: "2026-08-05T11:30:00.000Z",
            status: "CONFIRMED",
            priceAzn: 20,
            createdAtIso: "2026-07-01T00:00:00.000Z",
          }),
        );
      }
      throw new Error(`unexpected fetch to ${url}`);
    }) as unknown as typeof fetch;

    const { onRescheduled } = renderDialog();

    // Baku is UTC+4: "...T11:00:00.000Z" displays as "15:00" locally.
    const slotButton = await screen.findByRole("button", { name: "15:00" });
    await user.click(slotButton);
    await user.click(
      screen.getByRole("button", { name: messages.appointments.reschedule.confirm }),
    );

    await waitFor(() => expect(onRescheduled).toHaveBeenCalledTimes(1));

    const calls = vi.mocked(globalThis.fetch).mock.calls;
    const rescheduleCall = calls.find(([input]) => String(input).includes("/reschedule"));
    expect(rescheduleCall).toBeDefined();
    const [, init] = rescheduleCall!;
    expect(init).toMatchObject({ method: "POST" });
    expect(JSON.parse(init!.body as string)).toEqual({
      startsAtIso: "2026-08-05T11:00:00.000Z",
    });
    expect(onRescheduled).toHaveBeenCalledWith(
      expect.objectContaining({ id: "bkg_2", startsAtIso: "2026-08-05T11:00:00.000Z" }),
    );
  });

  it("shows SLOT_TAKEN alternatives as tappable options instead of the original grid", async () => {
    const user = userEvent.setup();
    let rescheduleAttempts = 0;
    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/slots")) {
        return Promise.resolve(
          jsonResponse(200, [
            { startsAtIso: "2026-08-05T11:00:00.000Z", endsAtIso: "2026-08-05T11:30:00.000Z" },
          ]),
        );
      }
      if (url.includes("/reschedule")) {
        rescheduleAttempts += 1;
        return Promise.resolve(
          jsonResponse(409, {
            statusCode: 409,
            error: "SLOT_TAKEN",
            message: "The requested slot is no longer available",
            details: {
              alternatives: [
                { startsAtIso: "2026-08-05T12:00:00.000Z", endsAtIso: "2026-08-05T12:30:00.000Z" },
              ],
            },
          }),
        );
      }
      throw new Error(`unexpected fetch to ${url}`);
    }) as unknown as typeof fetch;

    renderDialog();

    // Baku is UTC+4: "...T11:00:00.000Z" displays as "15:00" locally.
    const slotButton = await screen.findByRole("button", { name: "15:00" });
    await user.click(slotButton);
    await user.click(
      screen.getByRole("button", { name: messages.appointments.reschedule.confirm }),
    );

    await waitFor(() => expect(rescheduleAttempts).toBe(1));
    // "...T12:00:00.000Z" displays as "16:00" in Baku (UTC+4).
    expect(await screen.findByRole("button", { name: "16:00" })).toBeInTheDocument();
    expect(screen.getByText(messages.appointments.reschedule.alternativesTitle)).toBeInTheDocument();
  });
});
