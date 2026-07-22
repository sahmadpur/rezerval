import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { StepServices } from "./step-services";

function renderStep(onNext = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <StepServices defaultValues={{ services: [] }} onNext={onNext} onBack={vi.fn()} />
    </NextIntlClientProvider>,
  );
  return { onNext };
}

describe("StepServices", () => {
  it("blocks navigation when there are zero services", async () => {
    const user = userEvent.setup();
    const { onNext } = renderStep();
    const m = messages.business.register.services;

    await user.click(screen.getByRole("button", { name: messages.business.register.next }));

    expect(await screen.findByText(m.minServicesError)).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("allows navigation after adding a valid service row", async () => {
    const user = userEvent.setup();
    const { onNext } = renderStep();
    const m = messages.business.register.services;

    await user.click(screen.getByRole("button", { name: m.addService }));
    await user.type(screen.getByLabelText(m.nameAzLabel), "Kişi saç kəsimi");

    await user.click(screen.getByRole("button", { name: messages.business.register.next }));

    await waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({
        services: [expect.objectContaining({ nameAz: "Kişi saç kəsimi" })],
      }),
    );
  });
});
