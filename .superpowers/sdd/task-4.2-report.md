# Task 4.2: Invoice PDF + email + endpoints — Report

**Status:** DONE
**Worktree branch:** `worktree-agent-a07655647e60aad41`
**Commit:** `3d4e48b` — `feat(api): invoice PDF generation, delivery, owner endpoints`

## Test summary

- Unit (`npx jest --runInBand`): **120/120 passed**, 14 suites.
- E2E (`npx jest --config ./test/jest-e2e.json --runInBand`): **56/56 passed**, 5 suites.
- No leftover test rows in the shared dev Postgres DB after runs (verified via
  a scripted `business.findMany({ slug: { contains: 'test' } })` check = 0
  rows). No leftover files under `apps/api/storage/` (each spec cleans up its
  own on-disk PDFs in `afterAll`; `storage/` itself is gitignored).

## What was built

- `apps/api/src/billing/templates/invoice.html.ts` — pure `buildInvoiceHtml(data, locale)`
  + `formatDdMmYyyyBaku(date)`. az/ru/en labels, VAT line (percent + computed
  amount via `Prisma.Decimal`), FREE_PERIOD trial note (az source string
  verbatim from the brief; ru/en faithful equivalents). Tested directly
  (14 tests) without Playwright per the brief's guidance.
- `apps/api/src/billing/invoice-pdf.service.ts` — `InvoicePdfService.render(invoiceId)`:
  loads Invoice→Subscription→Business→Owner, builds HTML in the owner's
  `preferredLanguage`, renders via a lazily-launched, reused-per-process
  Playwright chromium instance (`OnModuleDestroy` closes it), writes to
  `<STORAGE_DIR>/invoices/<businessId>/<number>.pdf` (`STORAGE_DIR` env,
  default `./storage`, added to `.env`/`.env.example`/`config.ts`'s zod
  schema), persists `pdfPath` on the Invoice row. Trial month number/first
  payment date computed via 4.1's `trialMonthNumber`, anchored on the
  subscription's own `createdAt` (the "registration-like anchor" — this
  platform creates exactly one Subscription per Business, at registration).
- `apps/api/src/billing/invoicing-delivery.service.ts` —
  `InvoicingServiceWithDelivery extends InvoicingService`, overriding the
  `protected onInvoiceCreated` hook to render the PDF + `MailerService.send(...,
  'invoice_issued', ownerLocale, params, { invoiceId })`. **Deliberately a
  subclass, not an edit to 4.1's `invoicing.service.ts`**: keeps the 4.1 unit
  suite (which instantiates the base class directly with a minimal provider
  set) untouched, and keeps the file-ownership boundary clean. Bound over the
  `InvoicingService` DI token in `billing.module.ts` via `useClass`, so
  `InvoicingProcessor` gets it transparently. Every failure (PDF render or
  mail send) is caught and logged, never rethrown into `runDaily`'s loop —
  verified by two dedicated resilience tests (PDF failure, mailer failure)
  plus a real-invoice happy-path test.
- `apps/api/src/notifications/templates/invoice-issued.ts` — new
  `invoice_issued` template (az/ru/en subject+html), registered in
  `registry.ts`/`index.ts` following the existing `otp_code` pattern.
- `apps/api/src/billing/invoices.controller.ts` — `GET /billing/invoices`
  (owner list), `GET /billing/invoices/:id/pdf` (owner or admin; streams via
  `StreamableFile`; renders on demand if `pdfPath` missing/file gone; 403/404),
  `GET /billing/subscription` (owner; `SubscriptionDto` + trial banner
  `freeMonthsLeft`/`firstPaymentDate`/`firstPaymentAmount`, `null` outside
  TRIAL). Owner resolution is inline (`prisma.business.findFirst({ where: {
  ownerId } })`, 403 if none) with a `// TODO(controller): swap to OwnerGuard
  once businesses module merges` comment — `src/businesses/` was not touched.
- `packages/shared/src/api-types.ts` — additive: added the three trial
  banner fields to the existing `SubscriptionDto` (which already had
  `id/businessId/plan/.../amountAzn: number` etc. from an earlier baseline
  commit — reused verbatim, not redefined).
- `billing.module.ts` — wired `InvoicesController`, `InvoicePdfService`,
  the `InvoicingService → InvoicingServiceWithDelivery` `useClass` binding,
  imports `AuthModule` (SessionGuard) + `NotificationsModule` (MailerService).
- `playwright` added as an `apps/api` dependency; `npx playwright install
  chromium` run in this worktree. `.gitignore` gained a `storage/` entry.

## E2E coverage highlights (`invoices.e2e-spec.ts`)

- List: only the caller's own invoices, 403 with no owned business, 401 with
  no session.
- Download: owner downloads own PDF (200, real Chromium render, `pdfPath`
  persisted), a different owner gets 403, an admin gets 200 for any invoice,
  unknown id gets 404, render-on-demand confirmed when `pdfPath` starts null.
- Subscription: `null` banner fields when `ACTIVE`; the brief's worked
  example reproduced generically (registered "today" at Baku's calendar day
  → `freeMonthsLeft: 2`, `firstPaymentAmount: "30.00 AZN"`, `firstPaymentDate`
  = trialEndsAt formatted dd.MM.yyyy) so it passes on whatever date the suite
  runs, not just 2026-07-17..21; 401 with no session.

## Self-review / concerns

- **No float money math**: every amount either flows through 4.1's
  `Prisma.Decimal`-based `billing-math.ts` (`invoiceAmount`), or is Decimal
  arithmetic done locally (VAT amount = `Decimal(amountAzn).mul(vatPercent).div(100)`).
  `InvoiceDto.amountAzn: number` is a display-only `Number(decimal)`
  conversion at the API boundary with no further math performed on it —
  matches the existing convention (`BookingDto.priceAzn: number` etc.).
- **Pre-existing, unrelated lint noise**: `npx eslint` on touched/untouched
  files alike reports `@typescript-eslint/no-unsafe-*` and "Cannot find
  module '@rezerval/shared'" errors repo-wide (e.g. `src/users/users.controller.ts`,
  `src/admin/admin-users.service.ts`, both untouched by me) because ESLint/bare
  `tsc` don't build `packages/shared` first (the root `test` turbo task
  depends on `^build`; `lint` doesn't). Confirmed pre-existing and out of
  scope; ran `eslint --fix` to clean up all Prettier-fixable issues in my own
  new files, left the type-resolution noise as-is (consistent with the rest
  of the codebase).
- **Flaky full-suite run once**: one `npx jest --config jest-e2e.json`
  full-suite pass had 3 unrelated `admin-users.e2e-spec.ts` failures from
  hitting the real (Redis-backed) admin OTP rate limit (3 req/15 min) after
  I'd run the e2e suite several times in a row against the shared dev Redis.
  Cleared the `otp:req:email:admin@rezerval.az` key and reran clean (56/56).
  Not a code bug, just a side effect of repeated manual verification runs in
  a short window; noting it in case the controller/CI hits the same rate
  limit while merging multiple parallel tasks' e2e suites back-to-back.
- **`SubscriptionDto`/`InvoiceDto` shared-package edit**: only additive
  (3 new fields on `SubscriptionDto`), so should merge cleanly alongside
  the payments/admin-billing/web parallel worktrees; flagging in case of a
  `packages/shared/src/api-types.ts` merge conflict at integration time.
