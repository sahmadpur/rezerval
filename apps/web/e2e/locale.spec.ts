import { expect, test } from "@playwright/test";

import { API_BASE, fetchLastOtp, registerCustomerViaUi, resetOtpRateLimit, uniqueEmail } from "./helpers";

/**
 * Two independent locale checks:
 *  1. Switching az -> ru -> en on the public directory actually changes
 *     rendered copy (one distinctive string per locale).
 *  2. A customer's *stated* language preference (set at registration)
 *     drives which locale a later transactional email renders in.
 *
 * Scope note: the registration OTP itself (`POST /auth/register/start`)
 * always renders in `az` for a brand-new email, regardless of the UI's
 * current locale -- `OtpService.request` resolves locale from an existing
 * `User.preferredLanguage` row, and none exists yet at that point (see
 * `otp.service.ts`'s `resolveLocale`). There is no header/body field the
 * client can set to override this for a first-ever OTP. So this spec
 * completes registration (which *does* persist `preferredLanguage: "ru"`)
 * and then triggers a *second* OTP mail via `POST /auth/login/otp/start`
 * for that same, now-registered address -- the same underlying code path
 * a "log in with an email code" attempt takes -- and checks that one
 * rendered in `ru` via the test-support mail recorder.
 */
test.describe("locale", () => {
  test("switching az -> ru -> en changes the public directory's copy", async ({ page }) => {
    // `LanguageSwitcher` labels every option in the *currently active*
    // locale (next-intl's `locales.*` messages), not each language's own
    // name -- e.g. viewed from `az`, the switch-to-Russian option reads
    // "Rus" (Azerbaijani for "Russian"); viewed from `ru`, switch-to-English
    // reads "Английский" (Russian for "English").
    // Both the header (banner) and the footer (contentinfo) render a
    // LanguageSwitcher since the Caspian redesign -- scope to the header's.
    await page.goto("/az");
    await expect(page.getByRole("heading", { name: "Biznesləri kəşf edin" })).toBeVisible();

    await page.getByRole("banner").getByRole("combobox", { name: "Dili dəyiş" }).click();
    await page.getByRole("option", { name: "Rus" }).click();
    await expect(page).toHaveURL(/\/ru(\/|$)/);
    await expect(page.getByRole("heading", { name: "Найдите бизнес" })).toBeVisible();

    await page.getByRole("banner").getByRole("combobox", { name: "Сменить язык" }).click();
    await page.getByRole("option", { name: "Английский" }).click();
    await expect(page).toHaveURL(/\/en(\/|$)/);
    await expect(page.getByRole("heading", { name: "Discover businesses" })).toBeVisible();
  });

  test("a ru-preference customer's OTP mail renders in ru", async ({ page, request }) => {
    const email = uniqueEmail("ru-locale-customer");

    await registerCustomerViaUi(page, request, {
      email,
      fullName: "E2E Ru Customer",
      phoneDigits: "504445566",
      password: "customer1234!",
      preferredLanguage: "ru",
    });

    // Same request the "log in with an email code" tab's first step makes
    // (`login-otp-tab.tsx`) -- triggers a fresh OTP mail for this
    // now-registered, ru-preference address.
    await resetOtpRateLimit(request);
    const res = await request.post(`${API_BASE}/auth/login/otp/start`, { data: { email } });
    expect(res.ok()).toBeTruthy();

    const mail = await fetchLastOtp(request, email);
    expect(mail.locale).toBe("ru");
    expect(mail.subject).toContain("Ваш код подтверждения");
  });
});
