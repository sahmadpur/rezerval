import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@/messages/az.json";
import type { InvoiceDto } from "@rezerval/shared";

import { InvoiceTable } from "./invoice-table";

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const inv = messages.billing.invoices;

const unpaidInvoice: InvoiceDto = {
  id: "inv_1",
  number: "2026-00042",
  subscriptionId: "sub_1",
  periodStartIso: "2026-07-01T00:00:00.000Z",
  periodEndIso: "2026-08-01T00:00:00.000Z",
  plan: "STANDARD",
  amountAzn: 30,
  vatPercent: 0,
  status: "UNPAID",
  pdfPath: null,
  issuedAtIso: "2026-07-01T00:00:00.000Z",
  dueAtIso: "2026-07-08T00:00:00.000Z",
  paidAtIso: null,
};

function renderTable(invoices: InvoiceDto[]) {
  render(
    <NextIntlClientProvider locale="az" messages={messages}>
      <InvoiceTable invoices={invoices} />
    </NextIntlClientProvider>,
  );
}

describe("InvoiceTable", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("shows the placeholder payment-unavailable dialog when Pay returns 503 PAYMENT_NOT_AVAILABLE", async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse(503, {
        statusCode: 503,
        error: "ServiceUnavailable",
        message: "PAYMENT_NOT_AVAILABLE",
      }),
    );

    renderTable([unpaidInvoice]);

    await user.click(screen.getByRole("button", { name: inv.pay }));

    await waitFor(() =>
      expect(screen.getByRole("dialog")).toHaveTextContent(inv.payDialog.message),
    );
    expect(screen.getByText(inv.payDialog.title)).toBeInTheDocument();
  });

  it("does not render a Pay button for a PAID invoice", () => {
    renderTable([{ ...unpaidInvoice, status: "PAID" }]);

    expect(screen.queryByRole("button", { name: inv.pay })).not.toBeInTheDocument();
  });
});
