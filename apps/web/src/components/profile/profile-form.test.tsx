import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { ProfileForm } from "./profile-form";

// next-intl's client-side navigation (Link/useRouter/usePathname) requires
// an app-router context RTL doesn't provide -- same stub as
// trial-banner.test.tsx / change-plan-dialog.test.tsx.
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/az/profile",
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderForm() {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <ProfileForm email="customer@example.com" defaultFullName="Əli Vəliyev" defaultLanguage="az" />
    </NextIntlClientProvider>,
  );
}

describe("ProfileForm", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("rejects an invalid phone number and does not call the API", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn();
    renderForm();

    const phoneDigits = screen.getByLabelText(messages.profile.phoneLabel);
    await user.clear(phoneDigits);
    await user.type(phoneDigits, "12345"); // too short: not 9 digits

    await user.click(screen.getByRole("button", { name: messages.profile.save }));

    expect(await screen.findByText(messages.common.invalidPhone)).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("submits phone + language to POST /auth/complete-profile with a valid phone", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(200, {}));
    renderForm();

    const phoneDigits = screen.getByLabelText(messages.profile.phoneLabel);
    await user.clear(phoneDigits);
    await user.type(phoneDigits, "501234567");

    await user.click(screen.getByRole("button", { name: messages.profile.save }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(String(url)).toContain("/auth/complete-profile");
    const body = JSON.parse(init!.body as string);
    expect(body).toMatchObject({ phone: "+994501234567", preferredLanguage: "az" });
  });
});
