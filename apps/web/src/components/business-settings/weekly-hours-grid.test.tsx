import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import type { WorkingHoursDay } from "./types";
import { WeeklyHoursGrid } from "./weekly-hours-grid";

const h = messages.businessSettings.hours;
const mondayLabel = h.weekdayFull["1"];

function renderGrid(onChange = vi.fn(), defaultValue: WorkingHoursDay[] = []) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <WeeklyHoursGrid defaultValue={defaultValue} onChange={onChange} idPrefix="business" />
    </NextIntlClientProvider>,
  );
  return { onChange };
}

describe("WeeklyHoursGrid", () => {
  it("emits a weekday row with integer minutes-from-midnight when toggled open", async () => {
    const user = userEvent.setup();
    const { onChange } = renderGrid();

    await user.click(screen.getByRole("switch", { name: mondayLabel }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const payload = onChange.mock.calls[0][0] as WorkingHoursDay[];
    expect(payload).toHaveLength(1);
    expect(payload[0].weekday).toBe(1);
    expect(Number.isInteger(payload[0].startMin)).toBe(true);
    expect(Number.isInteger(payload[0].endMin)).toBe(true);
  });

  it("reports edited start/end times as integer minutes-from-midnight", async () => {
    const user = userEvent.setup();
    const { onChange } = renderGrid();

    await user.click(screen.getByRole("switch", { name: mondayLabel }));

    const startSelect = screen.getByRole("combobox", {
      name: `${h.startLabel} ${mondayLabel}`,
    });
    await user.selectOptions(startSelect, "600");

    const endSelect = screen.getByRole("combobox", {
      name: `${h.endLabel} ${mondayLabel}`,
    });
    await user.selectOptions(endSelect, "1080");

    const payload = onChange.mock.calls.at(-1)?.[0] as WorkingHoursDay[];
    expect(payload).toEqual([{ weekday: 1, startMin: 600, endMin: 1080 }]);
    expect(Number.isInteger(payload[0].startMin)).toBe(true);
    expect(Number.isInteger(payload[0].endMin)).toBe(true);
  });

  it("drops the day from the payload when toggled back closed", async () => {
    const user = userEvent.setup();
    const { onChange } = renderGrid(vi.fn(), [{ weekday: 1, startMin: 540, endMin: 1080 }]);

    await user.click(screen.getByRole("switch", { name: mondayLabel }));

    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});
