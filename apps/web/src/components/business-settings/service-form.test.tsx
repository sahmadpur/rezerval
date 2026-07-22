import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { ServiceForm } from "./service-form";

function renderForm(onSubmit = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <ServiceForm onSubmit={onSubmit} />
    </NextIntlClientProvider>,
  );
  return { onSubmit };
}

const f = messages.businessSettings.services.form;

describe("ServiceForm", () => {
  it("requires the az name and does not submit without it", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    await user.clear(screen.getByLabelText(f.durationLabel));
    await user.type(screen.getByLabelText(f.durationLabel), "30");
    await user.clear(screen.getByLabelText(f.priceLabel));
    await user.type(screen.getByLabelText(f.priceLabel), "20");

    await user.click(screen.getByRole("button", { name: f.save }));

    expect(await screen.findByText(messages.common.requiredField)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("allows empty ru/en names and submits numeric fields as numbers once az name is set", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();

    await user.type(screen.getByLabelText(f.nameAzLabel), "Saç kəsimi");
    await user.clear(screen.getByLabelText(f.durationLabel));
    await user.type(screen.getByLabelText(f.durationLabel), "30");
    await user.clear(screen.getByLabelText(f.priceLabel));
    await user.type(screen.getByLabelText(f.priceLabel), "20");

    // ru/en left untouched (empty) on purpose.
    await user.click(screen.getByRole("button", { name: f.save }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        nameAz: "Saç kəsimi",
        nameRu: "",
        nameEn: "",
        durationMin: 30,
        priceAzn: 20,
        bufferMin: 0,
      }),
    );
  });
});
