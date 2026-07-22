import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { HoursTab } from "./hours-tab";
import type { BusinessOwnerStaffDto, NormalizedWorkingHours } from "./types";

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const h = messages.businessSettings.hours;

describe("HoursTab", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(200, {}));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("drops a deleted staff member's override from the save payload", async () => {
    const user = userEvent.setup();

    const workingHours: NormalizedWorkingHours = {
      businessHours: [],
      staffOverrides: [
        { staffId: "s1", hours: [{ weekday: 1, startMin: 540, endMin: 1080 }] },
      ],
    };
    const staffMember: BusinessOwnerStaffDto = {
      id: "s1",
      name: "Ali",
      isActive: true,
      serviceIds: [],
    };

    const { rerender } = render(
      <NextIntlClientProvider locale="az" messages={messages}>
        <HoursTab workingHours={workingHours} staff={[staffMember]} onSaved={vi.fn()} />
      </NextIntlClientProvider>,
    );

    // Simulate the Staff tab deleting this member: the parent orchestrator
    // re-renders HoursTab with an updated `staff` prop, but `workingHours`
    // (only committed on save) still reflects the old override.
    rerender(
      <NextIntlClientProvider locale="az" messages={messages}>
        <HoursTab workingHours={workingHours} staff={[]} onSaved={vi.fn()} />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: h.save }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    const payload = JSON.parse(init!.body as string) as NormalizedWorkingHours;

    expect(payload.staffOverrides.find((override) => override.staffId === "s1")).toBeUndefined();
    expect(payload.staffOverrides).toEqual([]);
  });

  it("keeps other staff overrides intact when an unrelated member is deleted", async () => {
    const user = userEvent.setup();

    const workingHours: NormalizedWorkingHours = {
      businessHours: [],
      staffOverrides: [
        { staffId: "s1", hours: [{ weekday: 1, startMin: 540, endMin: 1080 }] },
        { staffId: "s2", hours: [{ weekday: 2, startMin: 600, endMin: 1020 }] },
      ],
    };
    const staff: BusinessOwnerStaffDto[] = [
      { id: "s1", name: "Ali", isActive: true, serviceIds: [] },
      { id: "s2", name: "Vali", isActive: true, serviceIds: [] },
    ];

    const { rerender } = render(
      <NextIntlClientProvider locale="az" messages={messages}>
        <HoursTab workingHours={workingHours} staff={staff} onSaved={vi.fn()} />
      </NextIntlClientProvider>,
    );

    rerender(
      <NextIntlClientProvider locale="az" messages={messages}>
        <HoursTab workingHours={workingHours} staff={[staff[1]]} onSaved={vi.fn()} />
      </NextIntlClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: h.save }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    const payload = JSON.parse(init!.body as string) as NormalizedWorkingHours;

    expect(payload.staffOverrides).toEqual([
      { staffId: "s2", hours: [{ weekday: 2, startMin: 600, endMin: 1020 }] },
    ]);
  });
});
