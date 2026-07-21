import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { BusinessRegisterWizard } from "./business-register-wizard";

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
  usePathname: () => "/az/business/register",
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

function renderWizard() {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <BusinessRegisterWizard />
    </NextIntlClientProvider>,
  );
}

async function fillStep1(user: ReturnType<typeof userEvent.setup>) {
  const m = messages.business.register.businessLegal;
  await user.type(screen.getByLabelText(m.publicNameLabel), "Baku Beauty Studio");
  await user.type(screen.getByLabelText(m.legalNameLabel), "Baku Beauty Studio MMC");
  await user.type(screen.getByLabelText(m.voenLabel), "1234567890");
  await user.type(screen.getByLabelText(m.contactFullNameLabel), "Ali Valiyev");
  await user.type(screen.getByLabelText(m.phoneLabel), "501234567");
  await user.type(screen.getByLabelText(m.emailLabel), "business@example.az");
  await user.type(screen.getByLabelText(m.cityLabel), "Bakı");
  await user.type(screen.getByLabelText(m.streetLabel), "Nizami küçəsi 10");
}

describe("BusinessRegisterWizard", () => {
  it("blocks navigation to the services step while step 1 is invalid", async () => {
    const user = userEvent.setup();
    renderWizard();

    expect(
      screen.getByText(messages.business.register.businessLegal.description),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: messages.business.register.next }));

    expect(
      screen.getByText(messages.business.register.businessLegal.description),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.business.register.services.description),
    ).not.toBeInTheDocument();
  });

  it("advances to the services step once step 1 is valid", async () => {
    const user = userEvent.setup();
    renderWizard();

    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: messages.business.register.next }));

    await waitFor(() =>
      expect(
        screen.getByText(messages.business.register.services.description),
      ).toBeInTheDocument(),
    );
  });
});
