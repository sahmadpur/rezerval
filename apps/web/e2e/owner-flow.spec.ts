import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { registerCustomerViaUi, uniqueEmail } from "./helpers";

/**
 * Owner registers a brand-new business through the full wizard with manual
 * confirm (`autoConfirmBookings: false`), a customer books a slot against
 * it (creating a PENDING booking, since confirm isn't automatic), and the
 * owner confirms it from the calendar.
 *
 * Scope note (documented, matches the task brief's own suggested
 * reduction): this spec stops at "owner confirms the PENDING booking".
 * Marking a booking COMPLETED requires `startsAt` to already be in the
 * past (`BookingsService#complete` enforces `now >= booking.startsAt`,
 * and the calendar UI only renders the "Complete" button once that's
 * true -- see `action-sheet.tsx`/`actions.ts`), and there is no supported
 * way to create a booking with a past `startsAt` (slot availability only
 * ever offers future slots) or to fast-forward the *booking* clock the
 * way `/test/advance-invoicing` fast-forwards the *billing* clock. The
 * COMPLETED transition itself is already covered by
 * `apps/api/src/bookings/*.e2e-spec.ts` and unit tests -- this spec's job
 * is the UI wiring up to and including "confirm", which it does cover.
 */

const WEEKDAY_LABEL = {
  saturday: /^Şənbə$/,
  sunday: /^Bazar$/,
} as const;

async function enableWorkingDay(page: Page, dayLabel: RegExp): Promise<void> {
  const row = page.locator("label").filter({ hasText: dayLabel });
  await row.getByRole("checkbox").click();
}

test("owner registers a manual-confirm business; a customer's booking lands PENDING; owner confirms it", async ({
  page,
  request,
  browser,
}) => {
  const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const ownerEmail = uniqueEmail("owner");
  const businessName = `E2E Wizard Salon ${runTag}`;
  const voen = String(1_000_000_000 + Math.floor(Math.random() * 899_999_999));

  await test.step("register the owner account", async () => {
    await registerCustomerViaUi(page, request, {
      email: ownerEmail,
      fullName: "E2E Test Owner",
      phoneDigits: "509876543",
      password: "owner1234!",
    });
    await expect(page).toHaveURL(/\/az\/dashboard/);
  });

  let slug = "";

  await test.step("register a new business via the wizard, with manual confirm", async () => {
    await page.goto("/az/business/register");

    // Step 1: business & legal info.
    await page.locator("#business-publicName").fill(businessName);
    await page.locator("#business-legalName").fill(`${businessName} MMC`);
    await page.locator("#business-voen").fill(voen);
    await page.locator("#business-contactFullName").fill("E2E Test Owner");
    await page.locator("#business-phone").fill("509876543");
    await page.locator("#business-email").fill(ownerEmail);
    await page.locator("#business-city").fill("Baku");
    await page.locator("#business-street").fill("Test küçəsi 1");
    await page.getByRole("button", { name: "Növbəti" }).click();

    // Step 2: services -- one paid service.
    await page.getByRole("button", { name: "Xidmət əlavə et" }).click();
    await page.locator("#service-0-nameAz").fill("E2E Xidməti");
    await page.locator("#service-0-priceAzn").fill("20");
    await page.getByRole("button", { name: "Növbəti" }).click();

    // Step 3: working hours -- enable every day (Mon-Fri default already
    // on) so slot availability never depends on which day of the week the
    // suite happens to run.
    await enableWorkingDay(page, WEEKDAY_LABEL.saturday);
    await enableWorkingDay(page, WEEKDAY_LABEL.sunday);
    await page.getByRole("button", { name: "Növbəti" }).click();

    // Step 4: staff -- one member, assigned to the one service.
    await page.getByRole("button", { name: "Heyət üzvü əlavə et" }).click();
    await page.locator("#staff-0-name").fill("E2E Staff Member");
    await page.getByRole("checkbox").first().click();
    await page.getByRole("button", { name: "Növbəti" }).click();

    // Step 5: policies & plan -- uncheck auto-confirm (manual confirm).
    await page
      .locator("label")
      .filter({ hasText: "Rezervasiyaları avtomatik təsdiqlə" })
      .getByRole("checkbox")
      .click();
    await page.getByRole("button", { name: "Növbəti" }).click();

    // Step 6: review & submit.
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/businesses") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Biznesi qeydiyyatdan keçir" }).click(),
    ]);
    expect(response.ok()).toBeTruthy();
    const body = (await response.json()) as { business: { id: string; slug: string } };
    slug = body.business.slug;
    expect(slug).toBeTruthy();

    await expect(page).toHaveURL(/\/az\/dashboard/);
  });

  let bookingId = "";
  let startsAtIso = "";

  await test.step("a customer books a slot against the new business", async () => {
    const customerContext = await browser.newContext();
    const customerPage = await customerContext.newPage();
    const customerRequest = customerContext.request;

    await registerCustomerViaUi(customerPage, customerRequest, {
      email: uniqueEmail("customer-owner-flow"),
      fullName: "E2E Booking Customer",
      phoneDigits: "501112233",
      password: "customer1234!",
    });

    await customerPage.goto(`/az/b/${slug}`);
    // Scoped to the services section: the Caspian profile header/sticky CTA
    // also expose generic "Rezervasiya et" links without a service preselect.
    await customerPage.locator("#services").getByRole("link", { name: "Rezervasiya et" }).first().click();
    await expect(customerPage).toHaveURL(new RegExp(`/az/b/${slug}/book`));

    await customerPage.getByRole("button", { name: "İstənilən işçi" }).click();

    const slotButton = customerPage.getByRole("button", { name: /^\d{2}:\d{2}$/ }).first();
    await expect(slotButton).toBeVisible({ timeout: 15_000 });
    await slotButton.click();

    const [bookingResponse] = await Promise.all([
      customerPage.waitForResponse(
        (res) => res.url().endsWith("/api/v1/bookings") && res.request().method() === "POST",
      ),
      customerPage.getByRole("button", { name: "Rezervasiyanı təsdiqlə" }).click(),
    ]);
    expect(bookingResponse.ok()).toBeTruthy();
    const bookingBody = (await bookingResponse.json()) as {
      id: string;
      startsAtIso: string;
      status: string;
    };
    bookingId = bookingBody.id;
    startsAtIso = bookingBody.startsAtIso;
    // Manual confirm -> the booking is created PENDING, not auto-CONFIRMED.
    expect(bookingBody.status).toBe("PENDING");

    await expect(
      customerPage.getByRole("heading", { name: "Rezervasiyanız təsdiqləndi!" }),
    ).toBeVisible();

    await customerContext.close();
  });

  await test.step("owner sees the PENDING booking on the calendar and confirms it", async () => {
    await page.goto("/az/business/calendar");

    // Navigate the day view to the booking's date (Asia/Baku calendar day).
    const bakuDateKey = (iso: string) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Baku" }).format(new Date(iso));
    const todayKey = bakuDateKey(new Date().toISOString());
    const targetKey = bakuDateKey(startsAtIso);
    const dayDelta = Math.round(
      (new Date(`${targetKey}T00:00:00Z`).getTime() - new Date(`${todayKey}T00:00:00Z`).getTime()) /
        86_400_000,
    );
    for (let i = 0; i < dayDelta; i++) {
      // eslint-disable-next-line no-await-in-loop -- must click sequentially, one day at a time
      await page.getByRole("button", { name: "Növbəti" }).click();
    }

    const card = page.getByTestId(`booking-card-${bookingId}`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.click();

    await expect(page.getByRole("heading", { name: "Rezervasiya təfərrüatları" })).toBeVisible();
    await expect(page.getByText("Gözləyir")).toBeVisible(); // PENDING status badge

    await page.getByRole("button", { name: "Təsdiqlə" }).click();
    await expect(page.getByText("Rezervasiya təsdiqləndi.")).toBeVisible();
  });
});
