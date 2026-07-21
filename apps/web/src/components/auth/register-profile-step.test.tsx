import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { RegisterProfileStep } from "./register-profile-step";

function renderStep(onSubmit = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <RegisterProfileStep email="user@example.az" code="123456" onSubmit={onSubmit} />
    </NextIntlClientProvider>,
  );
  return { onSubmit };
}

describe("RegisterProfileStep", () => {
  it("rejects an invalid phone number client-side and does not submit", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderStep();

    await user.type(screen.getByLabelText(messages.auth.register.fullNameLabel), "Ali Valiyev");
    // Only 5 digits instead of the required 9 -> invalid +994 phone.
    await user.type(screen.getByLabelText(messages.auth.register.phoneLabel), "12345");
    await user.type(screen.getByLabelText(messages.auth.register.passwordLabel), "supersecret");

    await user.click(screen.getByRole("button", { name: messages.auth.register.createAccount }));

    expect(await screen.findByText(messages.common.invalidPhone)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits valid data with a normalized +994 phone number", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderStep();

    await user.type(screen.getByLabelText(messages.auth.register.fullNameLabel), "Ali Valiyev");
    await user.type(screen.getByLabelText(messages.auth.register.phoneLabel), "501234567");
    await user.type(screen.getByLabelText(messages.auth.register.passwordLabel), "supersecret");

    await user.click(screen.getByRole("button", { name: messages.auth.register.createAccount }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "user@example.az",
        code: "123456",
        fullName: "Ali Valiyev",
        phone: "+994501234567",
        password: "supersecret",
      }),
    );
  });
});
