# Task 4.4 report: Dunning — grace, lockout, reactivation

## Status: DONE

Worktree branch: `worktree-agent-a41a437995a5e1b50`
(committed on top of `945f0ad merge: task 2.4 business settings pages`)

## What was built

### `DunningService` (`apps/api/src/billing/dunning.service.ts`)

`runDaily(now: Date): Promise<void>`, invoked by `InvoicingProcessor` right
after `InvoicingService.runDaily` in the same daily BullMQ job (`billing.module.ts`'s
`0 5 * * *` Asia/Baku cron — unchanged schedule, just an added second step).

State machine, keyed off invoice age in **whole Asia/Baku calendar days**
since `issuedAt` (issuance day itself is age 0):

- age ≥ 1 → subscription → `GRACE` (only if currently `TRIAL`/`ACTIVE` —
  status-guarded `updateMany`, never "promotes" an already-`LOCKED`
  subscription back up) + `payment_warning_1` email.
- age ≥ 4 → `payment_warning_4` email.
- age ≥ 7 → invoice → `OVERDUE`, subscription → `LOCKED`, business →
  `READ_ONLY` (check-and-act `updateMany` on the invoice, same pattern as
  `AdminBillingService.markInvoicePaid`) + `account_locked` email.

Every email is deduped via the `Notification` log (`type` +
`relatedInvoiceId`, checked before send). The query underlying `runDaily`
only selects `status: UNPAID` invoices, so once an invoice crosses day 7 and
flips to `OVERDUE` it drops out of consideration on every later run — that's
what makes "already-LOCKED stays locked, never re-emails" true by
construction rather than a separate guard, and also what makes
`FREE_PERIOD` invoices structurally immune to dunning (different status
value entirely).

Thresholds use `>=`, not `===`: if a daily run is ever missed (downtime),
the next run still catches every threshold now crossed instead of silently
skipping one. In the normal day-by-day cron cadence this is indistinguishable
from checking exact days (verified by the day-by-day simulation test).

Pure day-age math lives in `apps/api/src/billing/dunning-math.ts`
(`ageInBakuDays`), mirroring `billing-math.ts`'s style — no I/O, exhaustively
unit tested including the two edge cases that matter for calendar-day (not
24h-bucket) arithmetic: a new Baku day turning over with <24h elapsed, and a
day *not* yet counted despite most of it having elapsed. Also verified
independent of the process's own `TZ`.

### `BillingReactivationService` extension (`apps/api/src/payments/billing-reactivation.service.ts`)

Extended (not rewritten) to also send `account_reactivated`, deduped per
invoice the same way `DunningService` dedupes its own emails. The two
existing Task 4.3 transitions (subscription `GRACE`/`LOCKED` → `ACTIVE`,
business `READ_ONLY` → `ACTIVE`) are untouched. Mail failures here are
caught and logged, never allowed to make reactivation itself look like it
failed (the state transitions are already committed by that point).

**Documented scope decision** (per the task's own resolution): only the
*paid* invoice's own subscription is reactivated. If the same subscription
has other UNPAID invoices outstanding, they keep running their own
independent dunning clocks in `DunningService` — paying one overdue invoice
does not retroactively settle another. This was Task 4.3's existing
behavior; 4.4 doesn't change it, just documents it explicitly in the
class doc comment.

### Carried requirement: `InvoicingService.runDaily` status filter

`apps/api/src/billing/invoicing.service.ts`: `runDaily` now queries
`subscription.findMany({ where: { status: { in: [TRIAL, ACTIVE, GRACE, LOCKED] } } })`
instead of every row, with a comment explaining the "debt keeps accruing
through GRACE/LOCKED until reactivation or an admin disables the account"
spec, and that a future `CANCELLED` status must not silently start being
billed without someone deciding at this line.

**Testability note (documented in the test file too):** the filter's actual
*exclusion* behavior can't be independently tested today — `SubscriptionStatus`
is a Postgres enum with exactly `TRIAL`/`ACTIVE`/`GRACE`/`LOCKED` as members,
so neither Prisma nor a raw `UPDATE ... SET status = 'CANCELLED'` can
produce a row in that status; the enum type itself rejects the value. Per
the brief's own fallback instruction, this is skipped and documented rather
than worked around — it becomes testable once a later task adds `CANCELLED`
to the enum. What *is* tested: two new cases confirming `GRACE` and `LOCKED`
subscriptions are still billed on their billing day (re-confirming they
aren't accidentally excluded), and that billing a `LOCKED` subscription
doesn't itself touch its status.

### `POST /billing/change-plan` (`apps/api/src/billing/invoices.controller.ts`)

Owner-only (session-guarded, ownership resolved the same way the existing
`/billing/invoices`/`/billing/subscription` routes do — see that file's
`TODO(controller): swap to OwnerGuard` note, unrelated to this task).
`{ plan: "STANDARD" | "PREMIUM" }` → sets `pendingPlan` (applied by 4.1's
`runDaily` at the next billing cycle, unmodified). Idempotent: computes the
desired `pendingPlan` (`null` if requesting the current plan, else the
requested plan) and only writes + audits (`billing.change_plan`) if that
differs from the current `pendingPlan` — covers both "no-op if same as
current" and "clears pendingPlan if reverting to current" as the same code
path. Schema in `apps/api/src/billing/billing.schemas.ts`, reusing
`@rezerval/shared`'s existing `planSchema`.

### Mail templates (`apps/api/src/notifications/templates/`)

- `payment-warning.ts` — one renderer (`day: 1 | 4` drives "1st/2nd reminder"
  copy), registered under **two** registry keys (`payment_warning_1`,
  `payment_warning_4`) purely so `MailerService.send`'s `type` argument
  (which doubles as the `Notification.type` dedupe key) can tell them apart.
- `account-locked.ts`, `account-reactivated.ts` — one renderer each.
- All three az/ru/en, following `invoice-issued.ts`'s exact pattern
  (`baseLayout`, `BRAND_NAME` from `@rezerval/shared`, never hardcoded).
- Registered in `registry.ts`, exported from `templates/index.ts`.
- Content: invoice number, amount (`"30.00 AZN"` format), due date
  (`dd.MM.yyyy` Baku), days remaining until lockout (warnings only).

### READ_ONLY chain integration test

`apps/api/src/billing/dunning.e2e-spec.ts`: creates a fixture with an
8-day-old UNPAID invoice, calls the real `DunningService.runDaily` (pulled
from the booted `AppModule`), asserts subscription `LOCKED` + business
`READ_ONLY` + invoice `OVERDUE`, then hits the real
`GET /api/v1/public/businesses/:slug` and asserts `acceptingBookings: false`
(and `true` beforehand, as a control). Does **not** touch booking creation
(Task 3.2's 409 enforcement) — that module isn't in this worktree, per the
task brief.

## Test summary

- Unit (`npx jest --runInBand`): **21 suites / 176 tests passing**
  (includes the new `dunning-math.spec.ts`, `dunning.service.spec.ts` — the
  8-day day-by-day simulation is the centerpiece there — and
  `notifications/templates/dunning-templates.spec.ts`).
- E2E (`npx jest --config ./test/jest-e2e.json --runInBand`): **13 suites /
  143 tests passing** (includes the new `dunning.e2e-spec.ts` and the
  `POST /billing/change-plan` cases added to `invoices.e2e-spec.ts`).
- One transient failure was observed on a full e2e run in
  `businesses-registration.e2e-spec.ts` (a file this task doesn't touch) —
  a slug collision + FK-constrained cleanup failure consistent with another
  parallel agent's concurrent test run against the same shared dev DB
  (`Business.ownerId`/slug uniqueness meeting a genuinely concurrent writer).
  Re-ran that spec alone and the full e2e suite again immediately after:
  both fully green. No leftover rows from this task's own test prefixes
  (`dunning-test-*`, `dunning-e2e-test-*`, `billing-e2e-test-*`) were found
  when checked directly.

## Self-review notes

- **Day-boundary math in Baku TZ**: `ageInBakuDays` is calendar-day-based
  (via `bakuDateOf` + UTC-midnight diffing), not a 24h bucket — verified
  with a same-day-but-different-Baku-day case, a cross-midnight
  <24h-elapsed case, and independence from the process's own `TZ`.
- **Dedupe keys**: `Notification.type` + `relatedInvoiceId`, consistent
  between `DunningService`'s three types and `BillingReactivationService`'s
  `account_reactivated`. Check-then-act (no unique DB constraint backing
  it, unlike `InvoicingService`'s invoice-creation idempotency) — documented
  as an accepted limitation given `runDaily` is a single BullMQ repeatable
  job in practice.
- **Transition guards, status-filtered**: the `GRACE` transition and the
  `UNPAID → OVERDUE` invoice flip both use status-guarded `updateMany`
  (mirrors `AdminBillingService`'s check-and-act pattern), not unconditional
  `update`.
- **`InvoicingProcessor` ordering**: dunning runs after invoicing in the
  same job; documented why (keeps both sweeps' "today" in sync — though a
  same-day invoice is below every dunning threshold regardless).

## Files touched

Created:
- `apps/api/src/billing/dunning.service.ts`, `dunning.service.spec.ts`
- `apps/api/src/billing/dunning-math.ts`, `dunning-math.spec.ts`
- `apps/api/src/billing/dunning.e2e-spec.ts`
- `apps/api/src/billing/billing.schemas.ts`
- `apps/api/src/notifications/templates/payment-warning.ts`,
  `account-locked.ts`, `account-reactivated.ts`, `dunning-templates.spec.ts`

Modified:
- `apps/api/src/billing/invoicing.service.ts` (status filter)
- `apps/api/src/billing/invoicing.service.spec.ts` (+2 tests)
- `apps/api/src/billing/invoicing.processor.ts` (dunning wired in after invoicing)
- `apps/api/src/billing/billing.module.ts` (`DunningService` provider/export, `AuditModule` import)
- `apps/api/src/billing/invoices.controller.ts` (`POST /billing/change-plan`)
- `apps/api/src/billing/invoices.e2e-spec.ts` (+change-plan tests, +audit cleanup)
- `apps/api/src/payments/billing-reactivation.service.ts` (`account_reactivated` email)
- `apps/api/src/payments/payments.module.ts` (`NotificationsModule` import)
- `apps/api/src/notifications/templates/index.ts`, `registry.ts`

No new env vars — `.env.example` unchanged.

## Concerns for the controller

None blocking. Two things worth a second look:
1. The `CANCELLED`-status exclusion for `InvoicingService.runDaily`'s filter
   is documented but not directly testable until a later task adds that
   enum value — flagged above and in both the code comment and the spec
   file's comment.
2. The transient `businesses-registration.e2e-spec.ts` failure during one
   full-suite run (see Test summary) — almost certainly shared-dev-DB
   contention from a concurrent parallel-agent test run, not a regression
   from this task's changes (that file is untouched by this task, and a
   direct DB check found no leftover rows from my own test fixtures).

## Fix round (post-review)

Reviewer found two Important issues and one Minor. Addressed in commit
`fix(api): never gate dunning transitions on email delivery`.

### 1. Mail failure could block the lockout transition (Important)

`DunningService.processInvoice` runs its age>=1 / age>=4 / age>=7 blocks
sequentially inside one `try/catch` in `runDaily` that's scoped *per
invoice*, not per step. `sendOnce`'s call to `mailer.send` had no try/catch
of its own, so a throw at the day-1 or day-4 warning step propagated out of
`processInvoice` and skipped every later block in that same pass — on the
very call where an invoice first reaches age 7 (which satisfies all three
thresholds at once), a persistently-failing owner email would mean the
account never actually locked.

Fix: `sendOnce` now wraps `mailer.send` in its own try/catch (log, don't
rethrow), mirroring `BillingReactivationService.sendReactivatedEmailOnce`'s
existing pattern. State transitions are now provably independent of email
delivery succeeding.

Test added: `dunning.service.spec.ts` — *"a mailer failure on the day-1
warning does not block the same-pass day-7 lockout transition"*. Spies on
the real `MailerService.send`, makes it throw only for `payment_warning_1`
(delegating to the real implementation otherwise), calls `runDaily` once at
age 7, and asserts: `payment_warning_1`'s Notification row was never
written (proves the failure was real, not swallowed silently by dedupe),
`payment_warning_4` and `account_locked` still sent, and the invoice/
subscription/business all still transitioned to OVERDUE/LOCKED/READ_ONLY.

### 2. Multi-invoice scenario was untested (Important)

Now that GRACE/LOCKED subscriptions keep being billed (the 4.1-carried
requirement), a subscription can hold two UNPAID invoices aging
independently. Added one comprehensive test in `dunning.service.spec.ts` —
*"two UNPAID invoices on the same subscription run independent clocks:
paying one never resolves the other"*:

- Seeds invoice A already OVERDUE (subscription LOCKED, business READ_ONLY,
  with its own pre-existing `account_locked` Notification row) and invoice
  B fresh UNPAID on the *same* subscription.
- Runs dunning at B's age 1: B gets its own `payment_warning_1`; the
  already-LOCKED subscription is left alone (the existing TRIAL/ACTIVE
  status guard on the GRACE transition — no new code needed, just proven
  in this multi-invoice context).
- Pays A, calls `reactivation.onInvoicePaid(A)`: subscription → ACTIVE,
  business → ACTIVE, `account_reactivated` sent for A — and B, still
  UNPAID, is completely untouched by this.
- Continues B's clock against the now-ACTIVE subscription: day 4 →
  `payment_warning_4` for B; day 7 → B's own OVERDUE/LOCKED/READ_ONLY +
  its own `account_locked` Notification, independent of A's (A's row,
  asserted unchanged at exactly 1, proves the dedupe key is scoped per
  invoice, not per subscription).
- Confirms A stays `PAID` throughout, untouched by B's later runs.

This documents (via a passing test, not just prose) the semantics already
described in `BillingReactivationService`'s doc comment: paying one invoice
reactivates the whole subscription (unchanged Task 4.3 behavior), but does
not retroactively resolve any other UNPAID invoice, which keeps running its
own clock.

### 3. Minor: due date on the lockout email

`account_locked` (`account-locked.ts` + `AccountLockedParams`) now includes
`dueDate` (the invoice's original due date, `dd.MM.yyyy` Baku) alongside
`invoiceNumber`/`amount`, in all three locales. `DunningService` already had
`dueDate` computed for the warning emails; the age>=7 block's `sendOnce`
call now passes it through too.

### Verification

- Unit: `npx jest --runInBand` → **21 suites / 178 tests passing** (+2 from
  the fix round: the mailer-failure-doesn't-block-lockout test and the
  multi-invoice independent-clocks test).
- E2E: `npx jest --config ./test/jest-e2e.json --runInBand` → **13 suites /
  143 tests passing**, run three times after the fix to confirm stability
  (one run in between showed the same transient `businesses-registration.e2e-spec.ts`
  collision noted above — a shared-dev-DB race from a concurrent parallel
  agent, unrelated to this task; two immediate reruns were both fully
  green with no code changes in between).
