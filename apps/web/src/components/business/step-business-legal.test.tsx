import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { StepBusinessLegal } from "./step-business-legal";

function renderStep(onNext = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <StepBusinessLegal onNext={onNext} />
    </NextIntlClientProvider>,
  );
  return { onNext };
}

async function fillValidFieldsExceptVoen(user: ReturnType<typeof userEvent.setup>) {
  const m = messages.business.register.businessLegal;
  await user.type(screen.getByLabelText(m.publicNameLabel), "Baku Beauty Studio");
  await user.type(screen.getByLabelText(m.legalNameLabel), "Baku Beauty Studio MMC");
  await user.type(screen.getByLabelText(m.contactFullNameLabel), "Ali Valiyev");
  await user.type(screen.getByLabelText(m.phoneLabel), "501234567");
  await user.type(screen.getByLabelText(m.emailLabel), "business@example.az");
  await user.type(screen.getByLabelText(m.cityLabel), "Bakı");
  await user.type(screen.getByLabelText(m.streetLabel), "Nizami küçəsi 10");
}

describe("StepBusinessLegal", () => {
  it("rejects a VÖEN with only 9 digits and does not advance", async () => {
    const user = userEvent.setup();
    const { onNext } = renderStep();
    const m = messages.business.register.businessLegal;

    await fillValidFieldsExceptVoen(user);
    await user.type(screen.getByLabelText(m.voenLabel), "123456789");

    await user.click(screen.getByRole("button", { name: messages.business.register.next }));

    expect(await screen.findByText(m.voenError)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("advances with a valid 10-digit VÖEN and all required fields filled", async () => {
    const user = userEvent.setup();
    const { onNext } = renderStep();
    const m = messages.business.register.businessLegal;

    await fillValidFieldsExceptVoen(user);
    await user.type(screen.getByLabelText(m.voenLabel), "1234567890");

    await user.click(screen.getByRole("button", { name: messages.business.register.next }));

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({
        publicName: "Baku Beauty Studio",
        voen: "1234567890",
        phone: "+994501234567",
        legalForm: "MMC",
        category: "OTHER",
      }),
    );
  });
});
