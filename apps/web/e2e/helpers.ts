import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";

export const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:3001/api/v1";

export type AppLocale = "az" | "ru" | "en";

/** Unique per-run email so repeated local runs never collide with earlier
 * test data left in the shared (not reset-between-runs) dev database. */
export function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@e2e.rezerval.az`;
}

export interface RecordedMail {
  code: string;
  locale: string;
  subject: string;
}

/**
 * Reads back the most recently rendered OTP mail for `email` via the
 * test-only `GET /test/last-otp` endpoint (see
 * `apps/api/src/test-support/test-support.controller.ts`) -- the only way
 * to recover a plaintext OTP code, since `OtpCode.codeHash` is SHA-256
 * hashed at rest.
 *
 * Wrapped in `expect(...).toPass` (not a bare single request) purely as a
 * defensive retry against slow-CI scheduling jitter between the
 * triggering request resolving and this read -- `MailerService.send`
 * itself fully awaits the Redis write before the triggering HTTP response
 * is sent, so in practice this succeeds on the first attempt.
 */
export async function fetchLastOtp(
  request: APIRequestContext,
  email: string,
): Promise<RecordedMail> {
  let mail: RecordedMail | undefined;
  await expect(async () => {
    const res = await request.get(`${API_BASE}/test/last-otp`, { params: { email } });
    expect(res.ok(), `GET /test/last-otp?email=${email} -> ${res.status()}`).toBeTruthy();
    mail = (await res.json()) as RecordedMail;
  }).toPass({ timeout: 10_000 });
  return mail!;
}

/**
 * Clears the OTP request rate-limit counters (see
 * `test-support.controller.ts#resetOtpRateLimit`) before an OTP-triggering
 * step. Every request in this suite shares the test runner's one IP, so
 * without this the per-IP cap (3 requests / 15 min, Global Constraints)
 * gets exhausted partway through a normal run of several specs that each
 * register/log in a handful of users.
 */
export async function resetOtpRateLimit(request: APIRequestContext): Promise<void> {
  const res = await request.post(`${API_BASE}/test/reset-otp-rate-limit`);
  expect(res.ok(), `POST /test/reset-otp-rate-limit -> ${res.status()}`).toBeTruthy();
}

export interface AdvanceInvoicingResult {
  invoicesCreated: number;
}

/** Drives `POST /test/advance-invoicing` (see
 * `test-support.controller.ts`) -- runs the real `InvoicingService` +
 * `DunningService` `runDaily` as of `simulatedDateIso`. */
export async function advanceInvoicing(
  request: APIRequestContext,
  simulatedDateIso: string,
): Promise<AdvanceInvoicingResult> {
  const res = await request.post(`${API_BASE}/test/advance-invoicing`, {
    data: { simulatedDateIso },
  });
  expect(res.ok(), `POST /test/advance-invoicing -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as AdvanceInvoicingResult;
}

const SEND_CODE_RE = /Kod göndər|Отправить код|Send code/;
const VERIFY_CODE_RE = /Kodu təsdiqlə|Подтвердить код|Verify code/;
const CREATE_ACCOUNT_RE = /Hesab yarat|Создать аккаунт|Create account/;
// `tLocales("ru")`/`tLocales("en")` render in *whatever locale is
// currently active* (the page's own messages), not the target language's
// own name -- e.g. viewed from an `az` page, the "Russian" option's label
// is "Rus" (Azerbaijani for "Russian"), not "Русский". Every
// `registerCustomerViaUi` call in this suite registers through the `az`
// URL (see `RegisterOptions.locale`'s default), so these are az.json's
// `locales.*` values.
const LOCALE_OPTION_RE: Record<AppLocale, RegExp> = {
  az: /^Azərbaycan$/,
  ru: /^Rus$/,
  en: /^İngilis$/,
};

export interface RegisterOptions {
  email: string;
  fullName: string;
  /** 9 digits, no "+994" prefix (the UI field only holds the national part). */
  phoneDigits: string;
  password: string;
  /** Locale to register *through* (URL prefix). Defaults to "az". */
  locale?: AppLocale;
  /** Value to pick in the "preferred language" select on the profile step.
   * The field defaults to "az" regardless of the URL locale (a quirk of
   * `RegisterProfileStep`'s default prop) -- omit to leave it at "az". */
  preferredLanguage?: AppLocale;
}

/**
 * Drives the full customer registration wizard (email -> OTP -> profile)
 * through the real UI, reading the OTP back via the test-support endpoint
 * instead of a real inbox. Leaves the browser on `/dashboard`, logged in
 * (registration completes with an active session cookie).
 */
export async function registerCustomerViaUi(
  page: Page,
  request: APIRequestContext,
  options: RegisterOptions,
): Promise<void> {
  const locale = options.locale ?? "az";
  await resetOtpRateLimit(request);
  await page.goto(`/${locale}/register`);

  await page.locator("#register-email").fill(options.email);
  await page.getByRole("button", { name: SEND_CODE_RE }).click();

  const mail = await fetchLastOtp(request, options.email);

  await page.locator("#register-code").fill(mail.code);
  await page.getByRole("button", { name: VERIFY_CODE_RE }).click();

  await page.locator("#register-fullName").fill(options.fullName);
  await page.locator("#register-phone").fill(options.phoneDigits);
  await page.locator("#register-password").fill(options.password);

  if (options.preferredLanguage && options.preferredLanguage !== "az") {
    await page.locator("#register-preferredLanguage").click();
    await page.getByRole("option", { name: LOCALE_OPTION_RE[options.preferredLanguage] }).click();
  }

  await page.getByRole("button", { name: CREATE_ACCOUNT_RE }).click();
  await page.waitForURL(new RegExp(`/${locale}/dashboard`));
}

/** Logs an already-registered user in via the password tab, on `/login`. */
export async function loginWithPassword(
  page: Page,
  options: { email: string; password: string; locale?: AppLocale },
): Promise<void> {
  const locale = options.locale ?? "az";
  await page.goto(`/${locale}/login`);
  await page.locator("#login-email").fill(options.email);
  await page.locator("#login-password").fill(options.password);
  await page
    .getByRole("button", { name: /^(Daxil ol|Войти|Log in)$/ })
    .click();
  await page.waitForURL(new RegExp(`/${locale}/dashboard`));
}
