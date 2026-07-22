# Task 4.3: Payments — placeholder provider + manual admin path — Report

## Status: DONE

Worktree branch: `worktree-agent-aafc32b35e91e5c62`

## Files created

- `apps/api/src/payments/payment-provider.interface.ts` — `PaymentProvider` interface (verbatim contract), `PAYMENT_PROVIDER` DI token, `PaymentProviderNotConfiguredError`.
- `apps/api/src/payments/providers/placeholder-azbank.provider.ts` — `PlaceholderAzBankProvider`: every method throws `PaymentProviderNotConfiguredError` unless `AZBANK_API_KEY` is set; large header comment documenting exactly what a real AzBank integration needs to plug in (endpoints, signature verification header, credentials/env vars) — even "configured" behavior is a stub (fabricated `redirectUrl`/`externalRef`, no signature check, no network call).
- `apps/api/src/payments/providers/placeholder-azbank.provider.spec.ts` — 7 unit tests (unconfigured → throws for all 3 methods; configured → returns plausible shapes, rejects malformed callback payload).
- `apps/api/src/payments/billing-reactivation.service.ts` — `BillingReactivationService.onInvoicePaid(invoiceId)`: restores `Subscription.status` GRACE/LOCKED → ACTIVE and `Business.status` READ_ONLY → ACTIVE. Deliberately minimal (Task 4.4 will extend).
- `apps/api/src/payments/payments.service.ts` — `payInvoice` (ownership check via invoice→subscription→business chain, 409 on non-UNPAID/OVERDUE, 503 `PAYMENT_NOT_AVAILABLE` on unconfigured provider, else creates `Payment` INITIATED) and `handleAzBankCallback` (verify → match `Payment` by `externalRef` → SUCCEEDED: transactional Payment+Invoice update, then `onInvoicePaid`, then audit; FAILED: Payment only; idempotent no-op on a payment that's already resolved).
- `apps/api/src/payments/payments.controller.ts` — `POST /billing/invoices/:id/pay` (SessionGuard) and public `POST /payments/callback/azbank`. Lives here (not on `billing/invoices.controller.ts`, which doesn't exist in this worktree — Task 2.1/billing invoices controller are owned by parallel work) because both routes are entirely payment-provider orchestration.
- `apps/api/src/payments/payments.module.ts` — binds `PAYMENT_PROVIDER` → `PlaceholderAzBankProvider`; exports `BillingReactivationService` for `AdminModule`.
- `apps/api/src/payments/payments.e2e-spec.ts` — 11 e2e tests against the real dev Postgres.
- `apps/api/src/admin/admin-billing.schemas.ts` — zod schemas: `extendTrialSchema` (months 1-12), `discountSchema` (percent 0-100), `createAdminBusinessSchema`, `listAdminInvoicesQuerySchema`.
- `apps/api/src/admin/admin-billing.service.ts` — `markInvoicePaid` (MANUAL Payment SUCCEEDED, invoice PAID+paidAt+markedPaidByAdminId, `onInvoicePaid`, audit `admin.invoice.mark_paid`), `voidInvoice` (409 unless UNPAID/OVERDUE, audit `admin.invoice.void`), `extendTrial` (`addMonths`, restores TRIAL if new `trialEndsAt` is future, audit `admin.subscription.extend_trial`), `setDiscount` (audit `admin.subscription.discount`), `createBusiness` (creates owner User if unknown — no password, OTP login only; grants `BUSINESS_OWNER` to an existing user missing it; minimal Business (no services, `status: ACTIVE`); Subscription anchored on today's Asia/Baku calendar day via `bakuDateOf` from `billing-math.ts`, `withTrial` ? TRIAL+3mo : ACTIVE with `trialEndsAt = now`, `currentPeriodEnd = +1mo`; all inside one Prisma transaction; audit `admin.business.create`), `listInvoices` (paginated 20/page, status filter, includes business `publicName`).
- `apps/api/src/admin/admin-billing.controller.ts` — wired into the existing `AdminModule`; same guard stack as `AdminUsersController` (`SessionGuard` + `RolesGuard`/`@Roles('ADMIN')` + `DenyImpersonatedGuard`).
- `apps/api/src/admin/admin-billing.e2e-spec.ts` — 17 e2e tests against the real dev Postgres.

## Files modified

- `apps/api/src/admin/admin.module.ts` — registers `AdminBillingController`/`AdminBillingService`, imports `PaymentsModule` for `BillingReactivationService`.
- `apps/api/src/app.module.ts` — registers `PaymentsModule`.
- `apps/api/src/core/config.ts` (+ `config.spec.ts`) — added `AZBANK_API_KEY` (optional string, default `''`).
- `apps/api/.env.example` — documented `AZBANK_API_KEY`.
- `apps/api/src/notifications/mailer.service.spec.ts` — added `AZBANK_API_KEY: ''` to its manually-constructed `EnvConfig` literal (now a required field), same pattern Task 4.1 used for `VAT_PERCENT`.

## Contract implemented (verbatim signatures)

- `PaymentProvider.createPaymentSession(invoice): Promise<{redirectUrl, externalRef}>`, `.verifyCallback(payload, signatureHeader?): Promise<{externalRef, status}>`, `.refund(payment): Promise<{status:"REFUNDED"}>` — exact shapes from the brief.
- `POST /billing/invoices/:id/pay`: 503 `{statusCode:503, error:"ServiceUnavailable", message:"PAYMENT_NOT_AVAILABLE"}` when unconfigured; 409 when invoice not UNPAID/OVERDUE; 403 when caller isn't the business owner; 200 `{redirectUrl}` + Payment INITIATED when configured.
- `POST /payments/callback/azbank`: public; SUCCEEDED → Payment SUCCEEDED + Invoice PAID+paidAt + `onInvoicePaid` + audit `payment.callback` with `rawPayload` persisted; FAILED → Payment FAILED, invoice untouched; idempotent on repeat callbacks for an already-resolved payment.
- Admin: `mark-paid`, `void`, `extend-trial`, `discount`, `POST /admin/businesses`, `GET /admin/invoices?status=&page=` — all as specified, all audit-logged with the acting admin as `actorId`.

## Owner-resolution note (per task instructions)

`src/businesses/` does not exist in this worktree (Task 2.1 unmerged here). `payInvoice`'s ownership check resolves the business directly via the invoice's own `subscription → business` relation (no lookup needed by `ownerId` alone) — documented inline in `PaymentsService.payInvoice`'s doc comment as the point to swap for an `OwnerGuard` once one exists.

## Test summary

- Unit: `placeholder-azbank.provider.spec.ts` 7/7; `config.spec.ts` +2 for `AZBANK_API_KEY`.
- e2e: `payments.e2e-spec.ts` 11/11 (503 unconfigured incl. exact body, 403 non-owner, 401 no session, 409 non-payable, 200 INITIATED+redirectUrl when configured, 404 unknown invoice, SUCCEEDED full chain incl. GRACE/READ_ONLY reactivation + audit row, FAILED leaves invoice untouched, idempotent double-callback, 404 unknown externalRef, 503 callback while unconfigured).
- e2e: `admin-billing.e2e-spec.ts` 17/17 (mark-paid full chain incl. `markedPaidByAdminId` + reactivation + audit, 409/404/401, void + 409 on PAID, extend-trial date math + TRIAL restore + 400 on out-of-range months + 404, discount set + 0/100 boundaries + 400 out-of-range, business creation without trial → ACTIVE with anchor == today's Baku day + new owner user, business creation with trial → TRIAL + trialEndsAt ~+3mo, reuse of an existing (non-owner) user grants `BUSINESS_OWNER` without dropping existing roles, 401/403 gating, invoices list filter+pagination shape).
- Full suite: `npx jest --runInBand` → 11 suites / 106 tests passing. `npx jest --config ./test/jest-e2e.json --runInBand` → 6 suites / 73 tests passing.
- `npx tsc --noEmit`: clean except pre-existing `@rezerval/shared` module-resolution errors present on `main` before this task (verified via `git stash` — identical error set on the same pre-existing files; not something this task introduced or is in scope to fix).
- `npx eslint --fix` applied to all new files; remaining lint findings are the same pre-existing `@typescript-eslint/no-unsafe-*` noise caused by that same unresolved `@rezerval/shared` import (verified against the untouched `admin-users.*` files, which show the identical pattern on `main`).
- Shared-dev-DB hygiene verified post-run: `business` count back to 1 (seed), `subscription` count back to 1 (seed), `invoice`/`payment` counts back to 0, `user` count back to 3 (seed), no leftover `payment.callback`/`admin.*` audit rows. Found and fixed one real cleanup bug during self-review: `payments.e2e-spec.ts`'s `purgeTestData` deleted `Payment` rows but not the `payment.callback` `AuditLog` rows referencing them (their `targetId` is the Payment id, not tracked by the existing business/subscription cleanup) — fixed to delete those audit rows first.

## Concerns / things later tasks should know

- `BillingReactivationService.onInvoicePaid` is intentionally minimal (GRACE/LOCKED→ACTIVE, READ_ONLY→ACTIVE only) — Task 4.4 (dunning/grace-period enforcement) is expected to extend it, not replace it.
- `PlaceholderAzBankProvider` is a stub even when "configured" (`AZBANK_API_KEY` set) — it never makes a network call. Setting the key in tests only exercises the "configured" branch of callers; a real integration still needs to be written per the header comment.
- `POST /billing/invoices/:id/pay` currently only checks direct business ownership (`business.ownerId === userId`); no staff/co-owner concept exists yet.
- Admin-created businesses (`POST /admin/businesses`) set `phone`/`city`/`street` to `''` (Prisma requires non-null) since the brief's minimal field set doesn't include them — an admin/owner would need to fill these in later via the eventual business-edit flow.
- Observed one transient full-e2e-suite failure (6 tests, `admin-billing.e2e-spec.ts` + `admin-auth.e2e-spec.ts` + one other) while re-running the suite repeatedly back-to-back during self-review; root cause is almost certainly the shared OTP rate limiter (Global Constraints: max 3 requests/15 min per email) tripping on the fixed `admin@rezerval.az` address, which every admin e2e suite's `adminAgent()` helper re-authenticates against on every test run. Re-ran immediately after and got a clean 73/73 pass — not a code defect, but worth knowing if CI runs the full e2e suite multiple times in quick succession against the same shared dev DB/admin account.

## Review fix round: atomic status-guarded money transitions

Reviewer found 1 Critical + 3 Important bugs, all the same root cause: `findUnique` (check) followed by a separate `update` (act) is not atomic, so a concurrent/delayed write can slip between the two. Fixed all four, plus the two suggested minors, entirely by replacing every such invoice/payment status transition with a status-filtered `updateMany` (or an `updateMany` inside an interactive `$transaction` where a dependent row also needs to be written atomically) and branching on `count === 0` vs `count === 1`.

1. **CRITICAL — webhook resurrects a VOID invoice to PAID.** `PaymentsService.handleAzBankCallback`: the `Payment` INITIATED→SUCCEEDED transition is now `payment.updateMany({ where: { id, status: INITIATED }, ... })`; `claimed.count === 0` is treated as an idempotent no-op (duplicate delivery). Only after that atomic claim does the invoice get `invoice.updateMany({ where: { id, status: { in: PAYABLE_STATUSES } }, data: { status: PAID, paidAt } })`. If that returns `count === 0` (invoice was voided, or otherwise moved on, after `payInvoice` created the Payment), the tentative Payment SUCCEEDED is corrected back to FAILED (`reason: 'invoice_not_payable'` in the audit metadata), reactivation never runs, and the invoice is never touched. Test: `payments.e2e-spec.ts` — *"a SUCCEEDED callback for an invoice voided after payInvoice does not resurrect it to PAID (no reactivation)"* — voids the invoice via direct Prisma write between `payInvoice` and the callback, then asserts the invoice stays VOID, the Payment ends FAILED, and neither the subscription nor the business reactivate.

2. **Important — callback idempotency race.** Covered by the same `payment.updateMany({ where: { id, status: INITIATED }, ... })` guard used for fix #1 (applies to both the SUCCEEDED and FAILED branches) — the read-and-decide step is gone; the DB row lock on the single `UPDATE ... WHERE id = ? AND status = 'INITIATED'` statement is what decides who "wins". Test: `payments.e2e-spec.ts` — *"is safe under two truly concurrent SUCCEEDED callback deliveries for the same payment"* — fires two callback requests via `Promise.all`, asserts both return 200, the Payment ends SUCCEEDED exactly once, and exactly one `payment.callback` audit row exists.

3. **Important — `createBusiness` P2002 on ownerId → 500.** `Business.ownerId` is not actually `@unique` in this worktree's schema yet (Task 2.1's own fix for that is unmerged here), so the primary fix is an explicit pre-check inside the creation transaction: `tx.business.findFirst({ where: { ownerId: owner.id } })` → 409 `ConflictException` ("This user already owns a business") if one exists, before ever calling `tx.business.create`. Added a `Prisma.PrismaClientKnownRequestError` / `P2002` catch around the whole transaction as defense-in-depth for the race window between the pre-check and the create (and for if/when a DB-level unique constraint lands). Test: `admin-billing.e2e-spec.ts` — *"returns 409 when creating a business for an owner who already owns one"* — reuses a fixture owner's email, asserts 409 and that `business.count({ where: { ownerId } })` stays at 1.

4. **Important — `markInvoicePaid` double-submit.** Same shape as void: the invoice transition is now `tx.invoice.updateMany({ where: { id, status: { in: PAYABLE_STATUSES } }, data: { status: PAID, paidAt, markedPaidByAdminId } })` inside an interactive `$transaction`, and the `Payment` row is created in the *same* transaction only when `transitioned.count === 1` (preserving the original atomicity between the invoice flip and the Payment row, which a naive `updateMany`-then-separate-`create` would have lost). `count === 0` → 409 via a shared `notPayableConflict()` helper that re-reads the invoice for an accurate current-status message rather than trusting the stale pre-read. Test: `admin-billing.e2e-spec.ts` — *"mark-paid is double-submit safe: two sequential calls create exactly one Payment and the second gets 409"*.

**Minors:**
- `payment.callback` is now audited *before* `BillingReactivationService.onInvoicePaid()` runs (previously reactivation ran first), so a reactivation failure can never suppress the audit trail of what the payment itself did.
- `admin.invoice.mark_paid` audit metadata now includes `{ priorStatus, paymentId }`; `admin.invoice.void` audit metadata now includes `{ priorStatus }`. Both asserted in the existing mark-paid/void e2e tests.

**`voidInvoice`** got the same `updateMany`-guard treatment as `markInvoicePaid` for consistency (not explicitly called out as buggy, but it's the same check-then-act shape and a race between it and a concurrent mark-paid/webhook would have had the identical failure mode) — a 409 now correctly wins if the invoice was paid out from under a void call.

### Files touched in this round
- `apps/api/src/payments/payments.service.ts` — `handleAzBankCallback` rewritten around atomic status-guarded `updateMany` calls (fixes #1, #2, audit-before-reactivation minor).
- `apps/api/src/admin/admin-billing.service.ts` — `markInvoicePaid`, `voidInvoice` rewritten around atomic status-guarded `updateMany`/interactive transaction; `createBusiness` gained the owner pre-check + P2002 catch (fixes #3, #4, both audit-metadata minors); new private `notPayableConflict()` helper shared by mark-paid/void.
- `apps/api/src/payments/payments.e2e-spec.ts` — +2 tests (void-resurrection regression, concurrent-callback race).
- `apps/api/src/admin/admin-billing.e2e-spec.ts` — +2 tests (mark-paid double-submit, createBusiness owner-conflict), +2 existing tests extended with the new audit-metadata assertions.

### Test summary after the fix round
- Unit: `npx jest --runInBand` → 11 suites / 106 tests passing (unchanged from before this round — no unit-level tests touch these services directly).
- e2e: `npx jest --config ./test/jest-e2e.json --runInBand` → 6 suites / 77 tests passing (was 73; +4 new regression tests).
- `npx tsc --noEmit`: clean except the same pre-existing `@rezerval/shared` module-resolution noise noted above (unrelated to this round).
- `npx eslint --fix` applied to all four touched files; remaining findings are the same pre-existing `@rezerval/shared`-driven `@typescript-eslint/no-unsafe-*` noise.
- Shared-dev-DB hygiene reverified post-round: `business`/`subscription` counts back to 1 (seed), `invoice`/`payment` counts back to 0, `user` count back to 3 (seed).

## Post-approval minors: transactional webhook claim+flip, stale comment

Two trivial follow-ups before merge: (1) `handleAzBankCallback`'s SUCCEEDED branch now wraps the Payment-claim (`INITIATED`→`SUCCEEDED`) + invoice-flip (`updateMany` status-filtered → `PAID`) + not-payable correction (back to `FAILED`) in one interactive `prisma.$transaction` — a crash between the two writes can no longer leave `Payment=SUCCEEDED` / `invoice=UNPAID` stuck with nothing to self-heal on retry; guard semantics and zero-count handling are unchanged, only the atomicity boundary moved (audit + reactivation deliberately stay outside, as before). (2) Fixed the stale comment in `createBusiness`: verified against the live shared dev DB (`pg_indexes` on `Business`) that `Business_ownerId_key` (a real unique index) already exists there — applied by Task 2.1's migration via the shared Postgres instance — even though this worktree's own untouched `schema.prisma`/migration files (and thus its generated Prisma Client) don't declare it. Reworded both comments in `createBusiness` to state that accurately (DB already enforces it; this worktree's schema doesn't know about it; the pre-check + P2002 catch cover both realities) instead of flatly claiming the constraint "doesn't exist." Verified: `npx jest --config ./test/jest-e2e.json src/payments/payments.e2e-spec.ts src/admin/admin-billing.e2e-spec.ts --runInBand` → 2 suites / 32 tests passing; full unit suite still 106/106; `tsc --noEmit` clean (same pre-existing `@rezerval/shared` noise only); DB back to seed baseline.
