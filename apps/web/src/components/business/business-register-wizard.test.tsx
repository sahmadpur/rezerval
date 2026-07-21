import { render, screen, waitFor, within } from "@testing-library/react";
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

// The final-submit test below needs to inspect the exact POST body, so mock
// only `apiFetch` while keeping the real `ApiError` class (the wizard does
// `err instanceof ApiError` checks that must still work).
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, apiFetch: vi.fn() };
});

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

  it("drops a stale staff→service reference and reindexes correctly after removing a referenced service", async () => {
    const { apiFetch } = await import("@/lib/api");
    const mockApiFetch = vi.mocked(apiFetch);
    mockApiFetch.mockResolvedValue({ business: { id: "biz_1", slug: "baku-beauty-studio" } });

    const user = userEvent.setup();
    renderWizard();
    const next = messages.business.register.next;
    const servicesM = messages.business.register.services;
    const staffM = messages.business.register.staff;
    const reviewM = messages.business.register.review;

    // Step 1: business & legal.
    await fillStep1(user);
    await user.click(screen.getByRole("button", { name: next }));

    // Step 2: two services, "Kişi saç kəsimi" (A) then "Qadın saç kəsimi" (B).
    await waitFor(() => expect(screen.getByText(servicesM.description)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: servicesM.addService }));
    await user.type(screen.getByLabelText(servicesM.nameAzLabel), "Kişi saç kəsimi");
    await user.click(screen.getByRole("button", { name: servicesM.addService }));
    const nameAzInputs = screen.getAllByLabelText(servicesM.nameAzLabel);
    await user.type(nameAzInputs[nameAzInputs.length - 1], "Qadın saç kəsimi");
    await user.click(screen.getByRole("button", { name: next }));

    // Step 3: working hours — defaults (Mon–Fri) are already valid.
    await waitFor(() =>
      expect(
        screen.getByText(messages.business.register.workingHours.description),
      ).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: next }));

    // Step 4: staff — Ali, linked to both services.
    await waitFor(() => expect(screen.getByText(staffM.description)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: staffM.addStaff }));
    await user.type(screen.getByLabelText(staffM.nameLabel), "Ali");
    await user.click(screen.getByRole("checkbox", { name: "Kişi saç kəsimi" }));
    await user.click(screen.getByRole("checkbox", { name: "Qadın saç kəsimi" }));
    await user.click(screen.getByRole("button", { name: next }));

    // Step 5: policies & plan — defaults are already valid.
    await waitFor(() =>
      expect(
        screen.getByText(messages.business.register.policiesPlan.description),
      ).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: next }));

    // Step 6: review — jump back into the services step via its "Edit" link
    // (the services card is the 2nd of 5 review cards) and remove "Kişi saç
    // kəsimi" (A), the service Ali was linked to first.
    await waitFor(() => expect(screen.getByText(reviewM.description)).toBeInTheDocument());
    const editButtons = screen.getAllByRole("button", { name: reviewM.editStep });
    await user.click(editButtons[1]);

    await waitFor(() => expect(screen.getByText(servicesM.description)).toBeInTheDocument());
    const removeButtons = screen.getAllByRole("button", { name: servicesM.removeService });
    await user.click(removeButtons[0]);
    await user.click(screen.getByRole("button", { name: next }));

    // Walk forward again without touching staff — the wizard should have
    // already dropped the stale reference to the removed service when
    // leaving the services step.
    await waitFor(() =>
      expect(
        screen.getByText(messages.business.register.workingHours.description),
      ).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: next }));

    await waitFor(() => expect(screen.getByText(staffM.description)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: next }));

    await waitFor(() =>
      expect(
        screen.getByText(messages.business.register.policiesPlan.description),
      ).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: next }));

    // Review should now show Ali linked only to the remaining service, by
    // name — not a raw (and now-wrong) index.
    await waitFor(() => expect(screen.getByText(reviewM.description)).toBeInTheDocument());
    const staffCard = screen.getByText("Ali").closest("div");
    expect(within(staffCard!.parentElement!).getByText("Qadın saç kəsimi")).toBeInTheDocument();
    expect(screen.queryByText("Kişi saç kəsimi")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: reviewM.submit }));

    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1));
    const [, init] = mockApiFetch.mock.calls[0];
    const body = JSON.parse((init as RequestInit).body as string);

    expect(body.services).toHaveLength(1);
    expect(body.services[0].nameAz).toBe("Qadın saç kəsimi");
    // Assert by name mapping, not index equality: whatever index the
    // remaining service ends up at, Ali's serviceIndexes must point at it.
    const aliIndexes: number[] = body.staff[0].serviceIndexes;
    expect(body.staff[0].name).toBe("Ali");
    expect(aliIndexes.map((i: number) => body.services[i].nameAz)).toEqual(["Qadın saç kəsimi"]);
  });
});
