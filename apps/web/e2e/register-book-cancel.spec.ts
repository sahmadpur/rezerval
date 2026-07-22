import { expect, test } from "@playwright/test";

import { registerCustomerViaUi, uniqueEmail } from "./helpers";

/**
 * Full customer happy path against the seeded demo business
 * (`demo-barbershop`, seeded by `apps/api/prisma/seed.ts`, auto-confirm
 * bookings): register -> find the business in the public directory -> book
 * a slot -> see it under "my appointments" -> cancel it within the
 * cancellation window.
 *
 * The demo business's cancellation policy is 2 hours (schema default,
 * unmodified by the seed) and its working hours span Monday-Saturday
 * 09:00-18:00 (Asia/Baku) with a 13:00-14:00 break -- the date-strip loop
 * below skips any date with no open slots (i.e. Sundays) rather than
 * assuming "tomorrow" always has availability.
 */
test("customer registers, books the demo business, sees it in appointments, and cancels it", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("customer");

  await test.step("register a new customer", async () => {
    await registerCustomerViaUi(page, request, {
      email,
      fullName: "E2E Test Customer",
      phoneDigits: "501234567",
      password: "customer1234!",
    });
    await expect(page).toHaveURL(/\/az\/dashboard/);
  });

  await test.step("find the demo business", async () => {
    // The public directory *listing* (`GET /public/businesses`) deliberately
    // excludes `isTestAccount: true` businesses (`businesses.service.ts`'s
    // `listPublic`, `where: { isTestAccount: false }`) -- the seeded demo
    // business is one, so it can never appear in a directory search, only
    // be reached directly by slug (`GET /public/businesses/:slug` has no
    // such filter). Confirm the directory itself renders (the "discover
    // businesses" surface this task cares about), then navigate to the
    // business directly, the same way a shared link would.
    await page.goto("/az");
    await expect(page.getByRole("heading", { name: "Biznesləri kəşf edin" })).toBeVisible();

    await page.goto("/az/b/demo-barbershop");
    await expect(page.getByRole("heading", { name: "Demo Barbershop" })).toBeVisible();
  });

  await test.step("book the first available slot", async () => {
    // Preselects the service (skips straight to the "staff" step). The
    // Caspian profile header/sticky CTA also expose generic "Rezervasiya
    // et" links (wizard opens on the service step) -- scope to the
    // services section to keep the per-service deep link this step needs.
    await page.locator("#services").getByRole("link", { name: "Rezervasiya et" }).first().click();
    await expect(page).toHaveURL(/\/az\/b\/demo-barbershop\/book/);

    await page.getByRole("button", { name: "İstənilən işçi" }).click();

    // Try each date-strip button until one has open slots, skipping
    // "today" (index 0) entirely -- a slot booked for today could land
    // inside the 2-hour cancellation window depending on what time the
    // suite happens to run, and this spec needs to cancel successfully.
    // Also skips Sundays, the demo business's one closed day.
    const dateButtons = page.locator('main button[data-testid^="date-cell-"]');
    const dateCount = await dateButtons.count();
    let slotButton = page.getByRole("button", { name: /^\d{2}:\d{2}$/ }).first();
    let found = false;
    for (let i = 1; i < dateCount; i++) {
      await dateButtons.nth(i).click();
      // eslint-disable-next-line no-await-in-loop -- sequential probing by design
      if (await slotButton.first().isVisible().catch(() => false)) {
        found = true;
        break;
      }
      // eslint-disable-next-line no-await-in-loop
      await page.waitForTimeout(300);
      // eslint-disable-next-line no-await-in-loop
      if (await slotButton.first().isVisible().catch(() => false)) {
        found = true;
        break;
      }
    }
    expect(found, "expected at least one date in the next 14 days to have open slots").toBe(true);

    slotButton = page.getByRole("button", { name: /^\d{2}:\d{2}$/ }).first();
    await slotButton.click();

    await expect(page.getByRole("heading", { name: "Rezervasiyanı təsdiqləyin" })).toBeVisible();
    await page.getByRole("button", { name: "Rezervasiyanı təsdiqlə" }).click();

    await expect(page.getByRole("heading", { name: "Rezervasiyanız təsdiqləndi!" })).toBeVisible();
  });

  await test.step("see the booking under my appointments", async () => {
    await page.getByRole("link", { name: "Rezervasiyalarıma bax" }).click();
    await expect(page).toHaveURL(/\/az\/appointments/);

    await expect(page.getByText("Demo Barbershop")).toBeVisible();
  });

  await test.step("cancel it within the cancellation window", async () => {
    await page.getByRole("button", { name: "Ləğv et" }).click();
    await expect(page.getByRole("heading", { name: "Görüşü ləğv etmək istəyirsiniz?" })).toBeVisible();
    await page.getByRole("button", { name: "Bəli, ləğv et" }).click();

    await expect(page.getByText("Görüş ləğv edildi.")).toBeVisible();
  });
});
