import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { PoliciesForm } from "./policies-form";

const p = messages.businessSettings.policies;

const fixture = {
  cancellationPolicyHours: 4,
  autoConfirmBookings: true,
  requireCustomerFin: false,
};

function renderForm(onSubmit = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <PoliciesForm defaultValues={fixture} onSubmit={onSubmit} />
    </NextIntlClientProvider>,
  );
  return { onSubmit };
}

describe("PoliciesForm", () => {
  it("renders the fixture's values", () => {
    renderForm();

    expect(screen.getByLabelText(p.cancellationHoursLabel)).toHaveValue(4);
    expect(screen.getByRole("switch", { name: p.autoConfirmLabel })).toHaveAttribute(
      "data-checked",
      "",
    );
    expect(screen.getByRole("switch", { name: p.requireFinLabel })).not.toHaveAttribute(
      "data-checked",
      "",
    );
  });

  it("submits the full allowed policy set after changing only one field", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    await user.clear(screen.getByLabelText(p.cancellationHoursLabel));
    await user.type(screen.getByLabelText(p.cancellationHoursLabel), "12");
    await user.click(screen.getByRole("button", { name: p.save }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // Documented behavior: the Policies tab always submits the full allowed
    // set (cancellationPolicyHours, autoConfirmBookings, requireCustomerFin)
    // rather than a partial diff, since all three fields live on one small
    // form and partial-diffing adds complexity for no real benefit here.
    expect(onSubmit).toHaveBeenCalledWith({
      cancellationPolicyHours: 12,
      autoConfirmBookings: true,
      requireCustomerFin: false,
    });
  });
});
