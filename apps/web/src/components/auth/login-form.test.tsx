import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { LoginForm } from "./login-form";

// next-intl's client-side `useRouter`/`Link` delegate to next/navigation,
// which requires an app-router context that plain RTL rendering doesn't
// provide. Stub the pieces next-intl's navigation actually calls.
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/az/login",
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

function renderLoginForm() {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <LoginForm />
    </NextIntlClientProvider>,
  );
}

describe("LoginForm", () => {
  it("shows the password form by default", () => {
    renderLoginForm();

    expect(screen.getByLabelText(messages.auth.login.passwordLabel)).toBeInTheDocument();
  });

  it("switches to the email-code (OTP) flow when the OTP tab is selected", async () => {
    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("tab", { name: messages.auth.login.tabOtp }));

    expect(
      await screen.findByRole("button", { name: messages.auth.login.sendOtp }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(messages.auth.login.passwordLabel)).not.toBeInTheDocument();
  });
});
