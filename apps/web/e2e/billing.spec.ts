import { expect, test } from "@playwright/test";

import { advanceInvoicing, loginWithPassword } from "./helpers";

/**
 * Time-travels the demo business (`demo-barbershop`, seeded TRIAL
 * subscription) past its next billing anchor day via
 * `POST /test/advance-invoicing`, then checks the owner billing page shows
 * the resulting 0-AZN trial invoice, the trial banner, and that the
 * invoice's PDF actually downloads.
 *
 * The seed sets `billingAnchorDay` to whatever day-of-month the seed
 * happened to run on (capped at 28) -- rather than assuming a specific
 * value, this scans every day-of-month (1-28) of *next* calendar month
 * (Asia/Baku) and calls `advance-invoicing` for each; at most one of them
 * is the real anchor day and actually creates an invoice, the rest are
 * cheap no-ops. This also makes the spec idempotent across repeat runs
 * against the same (not reset-between-runs) dev database: if an earlier
 * run already billed that period, the assertions below still hold (the
 * invoice is simply already there).
 */
test("advancing to the demo business's next billing day produces a trial invoice with a working PDF", async ({
  page,
  request,
}) => {
  await test.step("log in as the seeded demo business owner", async () => {
    await loginWithPassword(page, { email: "owner@rezerval.az", password: "owner1234!" });
  });

  await test.step("advance billing to next month's anchor day", async () => {
    const { year, month } = nextBakuMonth();
    for (let day = 1; day <= 28; day++) {
      const simulatedDateIso = bakuNoonIso(year, month, day);
      // eslint-disable-next-line no-await-in-loop -- sequential probing by design
      await advanceInvoicing(request, simulatedDateIso);
    }
  });

  await test.step("the billing page shows the trial banner and a 0-AZN invoice", async () => {
    await page.goto("/az/business/billing");

    await expect(page.locator('[role="status"]')).toBeVisible();
    await expect(page.locator('[role="status"]')).toContainText("Sınaq müddətindən");

    const invoiceRow = page.locator("table tbody tr").first();
    await expect(invoiceRow).toBeVisible();
    await expect(invoiceRow).toContainText("0.00 AZN");
  });

  await test.step("the invoice PDF downloads (200)", async () => {
    const pdfLink = page.getByRole("link", { name: "PDF endir" }).first();
    await expect(pdfLink).toBeVisible();
    const href = await pdfLink.getAttribute("href");
    expect(href).toBeTruthy();

    // `page.request` (not the bare `request` fixture) shares cookies with
    // the already-logged-in browser context -- the pdf endpoint requires
    // an authenticated owner/admin session.
    const response = await page.request.get(href!);
    expect(response.ok()).toBeTruthy();
    expect(response.headers()["content-type"]).toContain("application/pdf");
  });
});

/** Next calendar month's `{year, month}` (1-indexed month), computed in Asia/Baku. */
function nextBakuMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Baku",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === "year")!.value);
  const month = Number(parts.find((p) => p.type === "month")!.value);
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** Baku-local noon (08:00 UTC, Asia/Baku is a fixed UTC+4 offset -- no DST)
 * on `year`-`month`-`day`, as an ISO instant. */
function bakuNoonIso(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}T08:00:00.000Z`;
}
