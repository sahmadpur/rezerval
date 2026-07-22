import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";

import { ChangePlanDialog } from "./change-plan-dialog";

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const d = messages.billing.changePlanDialog;

function renderDialog(onChanged = vi.fn()) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <ChangePlanDialog
        open
        onOpenChange={vi.fn()}
        currentPlan="STANDARD"
        onChanged={onChanged}
      />
    </NextIntlClientProvider>,
  );
  return { onChanged };
}

describe("ChangePlanDialog", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("posts the selected plan to /billing/change-plan", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(200, {}));
    const { onChanged } = renderDialog();

    await user.click(screen.getByRole("radio", { name: new RegExp(d.planPremiumName) }));
    await user.click(screen.getByRole("button", { name: d.submit }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0];
    expect(String(url)).toContain("/billing/change-plan");
    expect(init).toMatchObject({ method: "POST" });
    expect(JSON.parse(init!.body as string)).toEqual({ plan: "PREMIUM" });
    expect(onChanged).toHaveBeenCalledWith("PREMIUM");
  });

  it("treats a 404 (endpoint not deployed yet) as a graceful coming-soon toast, not an error", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse(404, { statusCode: 404, error: "Not Found", message: "Not Found" }),
    );
    const { onChanged } = renderDialog();

    await user.click(screen.getByRole("button", { name: d.submit }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    expect(onChanged).not.toHaveBeenCalled();
  });
});
