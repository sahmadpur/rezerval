# Task 4.1: Billing engine core — Report

## Status: DONE

Worktree branch: `worktree-agent-a652f1b0520bf9088`

## Files created

- `apps/api/src/billing/billing-math.ts` — pure billing date/money math (no I/O, no Prisma client, no Nest DI).
- `apps/api/src/billing/billing-math.spec.ts` — 30 tests.
- `apps/api/src/billing/invoicing.service.ts` — `InvoicingService.runDaily(now)`, real Prisma, transactional, idempotent.
- `apps/api/src/billing/invoicing.service.spec.ts` — 8 tests against the real dev Postgres.
- `apps/api/src/billing/invoicing.processor.ts` — thin BullMQ `WorkerHost` (`@Processor('billing')`); delegates entirely to `InvoicingService.runDaily(new Date())`.
- `apps/api/src/billing/billing.module.ts` — `BullModule.registerQueue({ name: 'billing' })` + a `BillingScheduler` (`OnModuleInit`) that registers the repeatable cron job `0 5 * * *` (Asia/Baku) with a fixed `jobId` (idempotent across restarts).

## Files modified

- `apps/api/src/app.module.ts` — registered `BillingModule`.
- `apps/api/src/core/config.ts` (+ `config.spec.ts`) — added `VAT_PERCENT` (optional non-negative int, default `0`).
- `apps/api/.env.example` — documented `VAT_PERCENT`.
- `apps/api/src/notifications/mailer.service.spec.ts` — added `VAT_PERCENT: 0` to its manually-constructed `EnvConfig` literal (now a required field).

## Contract implemented (verbatim signatures)

- `billingDateForMonth(anchorDay, year, monthIdx0): Date` — clamps to the real last day of the month (anchor 31 → Apr 30, Feb 28/29); returns Asia/Baku midnight as a UTC `Date`.
- `isBillingDay(anchorDay, todayBaku: {y,m,d}): boolean` — `todayBaku.m` is 1-indexed (documented on the `BakuDate` type).
- `trialMonthNumber(trialEndsAt, periodStart, registrationLikeAnchor): number | null` — 1..3 during trial, `null` once `periodStart >= trialEndsAt`.
- `invoiceAmount(plan, discountPercent, inTrial): Prisma.Decimal` — trial → `0.00`; otherwise plan price × (100 − discount%) / 100, `Decimal` math throughout (never floats).
- `nextInvoiceNumber(year, seq): string` → `INV-YYYY-NNNNNN`.
- `InvoicingService.runDaily(now: Date): Promise<{ created: number }>` — per the brief: applies `pendingPlan`, computes `[periodStart, periodEnd)`, idempotent invoice creation (pre-check + P2002 catch), `FREE_PERIOD`/no `dueAt` in trial vs `UNPAID`/`dueAt = issuedAt+7d` otherwise, `TRIAL→ACTIVE` on the first non-trial invoice, `currentPeriodEnd` updated, `vatPercent` from config. Invoice numbers come from a Postgres sequence `invoice_seq_<year>` created on demand (`CREATE SEQUENCE IF NOT EXISTS`) inside the same transaction as the invoice insert.
- Hook point for Task 4.2: `protected onInvoiceCreated(invoiceId: string): Promise<void>` — no-op, called after the transaction commits (so a future mailer/PDF failure there can never roll back the invoice).
- No filtering by `isTestAccount` — per the brief, test-account businesses still get invoiced (they're only excluded from revenue stats elsewhere).

## A real bug caught by the tests (worth flagging)

`date-fns-tz` v3's `toZonedTime()` encodes the target-zone wall-clock time into its returned `Date` via **local** setters (`setFullYear`/`setHours`), not UTC setters — the source confirms this (`resultDate.setFullYear(...); resultDate.setHours(...)`). Reading it back with the UTC getters (the pattern used elsewhere in this codebase's `slot-engine.ts`, though that file never actually reads a `toZonedTime` result back) silently produces the *wrong* date except when the process's system timezone happens to equal the target zone — which it does in this sandbox (`Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Baku'`), masking the bug locally. My first implementation used UTC getters and every `billingDateForMonth`/`bakuDateOf` test failed by exactly one day. Fixed by reading with local getters instead (`getFullYear`/`getMonth`/`getDate`), and verified the fix is correct under `TZ=UTC` and `TZ=America/New_York` as well as the sandbox default — see the comment on `bakuDateOf` in `billing-math.ts`.

## Test summary

- `billing-math.spec.ts`: 30/30 passing, re-verified green under `TZ=UTC` and `TZ=America/New_York` in addition to the sandbox default (Asia/Baku) — anchor clamping (31→Apr 30, Feb 28/29 incl. 2028 leap year), `isBillingDay` short-month clamping, trial month boundaries 1/2/3/null, discount math (PREMIUM 20% → 40.00), trial → 0.00, invoice number zero-padding.
- `invoicing.service.spec.ts`: 8/8 passing against the real shared dev Postgres — double-`runDaily` idempotency, pending-plan-applied-once, trial `FREE_PERIOD`/no `dueAt`, post-trial `UNPAID`/`dueAt+7d`/`TRIAL→ACTIVE`, non-billing-day no-op, gapless sequence across two invoices in one run, per-year sequence independence (verified via far-future years 2099/2100 so it can't collide with real data or be affected by repeat test runs), `onInvoiceCreated` hook invocation.
- Full suite: `npx jest` → 10 suites / 97 tests passing. `npx jest --config ./test/jest-e2e.json` → 1 suite / 17 tests passing.
- `npx tsc --noEmit` clean; `npx eslint "src/**/*.ts"` clean.
- Verified `node dist/src/main.js` boots the full `AppModule` cleanly and logs `[BillingScheduler] Registered repeatable billing job: "0 5 * * *" (Asia/Baku)`.

## Shared-dev-DB hygiene

The DB has one pre-existing seeded subscription (`demo-barbershop`, `billingAnchorDay=21`). Since `runDaily` necessarily scans *every* subscription row in the (shared) database, every test fixture deliberately avoids day-of-month 21 to guarantee it never touches that row, and the service/queries were run before/after to confirm: `subscription` count stays at 1, `invoice` count returns to 0, and no `billing-test-*` businesses are left behind. Test fixtures are cleaned up via `afterEach`/`afterAll` (delete by `billing-test-` slug prefix, not truncate). The two Postgres sequences created by tests (`invoice_seq_2026`, plus `invoice_seq_2099`/`invoice_seq_2100` from the year-rollover test) are left in place — they're schema-level objects analogous to what real production billing would create on demand, not test data, and removing them isn't part of "clean up test rows."

## Concerns / things the next task (4.2) should know

- `onInvoiceCreated(invoiceId)` is the intended hook for email/PDF; it currently does nothing and is called after the DB transaction commits.
- `runDaily` loads all subscriptions via `findMany()` with no pagination — fine at current scale, would need revisiting if the subscription table grows very large.
- `isDuplicateInvoiceError` narrows on `Prisma.PrismaClientKnownRequestError` + code `P2002`; if Task 4.2 or later adds other unique constraints touched inside the same transaction, this catch will also swallow those — currently safe because the invoice transaction only writes `Invoice` (unique on `subscriptionId_periodStart`) and updates `Subscription` by primary key.
