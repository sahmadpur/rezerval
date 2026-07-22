# Task 3.3: Booking notifications — Report

## Status: DONE

Branch: `worktree-agent-a545bb6424b2863bb` (this worktree)

## What was built

Replaced the Task 3.2 no-op `BOOKING_NOTIFICATIONS` binding with a real
implementation, per the brief's contract.

### New files

- `apps/api/src/notifications/booking-email-params.util.ts` — shared
  `bookingEmailInclude`/`BookingWithContext` (Prisma include shape used by
  both the service and the processor), `buildBookingEmailParams` (business
  name, `pickLocalized` service name, `dd.MM.yyyy`/`HH:mm` Asia/Baku
  date/time, optional staff name), `customerDisplayName`.
- `apps/api/src/notifications/reminder.processor.ts` — `ReminderProcessor`
  (`@Processor('reminders')`), `REMINDERS_QUEUE`, `REMINDER_JOB_NAME`,
  `reminderJobId(bookingId)`. Re-checks the booking is still `CONFIRMED`
  (with a customer) at fire time and dedupes via the `Notification` log
  before sending `booking_reminder`.
- `apps/api/src/notifications/templates/booking-{confirmed,reminder,
  cancelled-customer,cancelled-business,request-owner}.ts` — az-source,
  ru/en templates, wired into `templates/registry.ts` and `templates/index.ts`.
- Tests: `templates/booking-templates.spec.ts` (10 tests: render smoke
  tests, all locales), `reminder.processor.spec.ts` (3 tests: fires for
  CONFIRMED, skips non-CONFIRMED, dedupes — real Postgres, no Redis
  needed since `.process()` is called directly),
  `booking-notifications.service.spec.ts` (4 tests, added in code
  review follow-up: fully mocked deps, no DB/Redis — reminder-queue
  failure isolation on both `queue.add` and `queue.remove`, plus the
  exactly-24h delay boundary), `booking-notifications.e2e-spec.ts`
  (full `AppModule` + real Redis-backed BullMQ queue + real Postgres;
  10 tests covering every rule in the contract: confirm+schedule,
  <24h-skip, PENDING→owner, PENDING→CONFIRMED transition, both
  cancellation directions + job removal, walk-in silence, dedupe,
  independent per-party localization).

### Modified files

- `apps/api/src/notifications/booking-notifications.service.ts` — added
  `BookingNotificationsService` (kept `BookingNotifications` interface,
  `BOOKING_NOTIFICATIONS` token, and `NoopBookingNotificationsService`
  untouched/unused-but-available). Every send goes through a
  `sendOnce(bookingId, type, to, locale, params)` helper that checks the
  `Notification` log (`type` + `relatedBookingId`) before calling
  `MailerService.send` — mirrors `DunningService.sendOnce`.
- `apps/api/src/notifications/notifications.module.ts` — registers the
  `reminders` BullMQ queue, provides `CLOCK` (module doesn't get it from
  `BusinessesModule`, same convention as `bookings.module.ts`), provides
  `ReminderProcessor`, swaps `BOOKING_NOTIFICATIONS` to the real service.
- `apps/api/src/notifications/templates/{index,registry}.ts` — export/
  register the 5 new template types.

No changes to `bookings.service.ts`, `bookings.module.ts`, `apps/web`, or
`src/reports/` — the existing `BOOKING_NOTIFICATIONS` call sites in
`BookingsService` pick up the real implementation automatically via DI.

## Design notes / deviations from the brief's literal text

- **DEVIATION: `reminderJobId` is `reminder:<bookingId>:job`, not the
  brief's literal `reminder:<bookingId>`.** BullMQ's `Job.validateOptions`
  throws `Custom Id cannot contain :` for a custom `jobId` with exactly
  one colon (a compatibility carve-out only allows 0 or exactly-3
  colon-separated segments, for legacy repeatable-job ids). Discovered
  via a failing e2e test, not by inspection. Kept the same
  stable/derived/human-readable intent, just 3 segments instead of 2.
  Commented at the definition site (`reminder.processor.ts`).
- Reminder scheduling delay is computed via the injected `CLOCK`
  (`remindAt.getTime() - clock.now().getTime()`), so it's exactly
  deterministic in tests and skips (no job) when `<= 0` (booking <24h out,
  including the exact-24h boundary itself: `delay === 0` skips, `delay ===
  1` schedules — see `booking-notifications.service.spec.ts`'s "24h
  reminder-scheduling boundary" tests, added in code review follow-up).
- **Reminder-queue failure isolation** (code review follow-up):
  `scheduleReminder`'s `remindersQueue.add(...)` and `removeReminderJob`'s
  `remindersQueue.remove(...)` are now both wrapped in try/catch (logged,
  never rethrown) — same treatment `sendOnce` already had for
  `mailer.send`. Before this fix, a transient Redis error during
  `queue.add`/`queue.remove` would throw out of `onCreated`/
  `onStatusChange` into `BookingsService` and fail the booking mutation
  that triggered it (create/cancel/reschedule), even though the
  confirmation/cancellation email had already sent successfully.
- Owner-facing templates (`booking_request_owner`,
  `booking_cancelled_business`) get an extra `customerName` param (the
  registered customer's `fullName`, or the walk-in name) beyond the
  brief's literal params list — needed for the email to be useful to the
  owner, doesn't affect the customer-facing templates or any test
  assertion in the contract.
- Business names have no per-locale variants in the schema (only
  `Business.publicName`) — `pickLocalized` is applied to the *service*
  name only, per an explicit schema check, not assumed.

## Tests

This task's own files, isolated (both commands re-verified clean and
stable across repeated runs after the code-review fix):

- Unit (`jest --runInBand`, `src/notifications` only): **6/6 suites,
  39/39 tests pass.** 3 new unit spec files added by this task:
  `templates/booking-templates.spec.ts` (10), `reminder.processor.spec.ts`
  (3), `booking-notifications.service.spec.ts` (4, added in code review
  follow-up) — **17 new unit tests total**, plus the 3 pre-existing
  `src/notifications` suites (`mailer.service.spec.ts`,
  `templates/dunning-templates.spec.ts`, `templates/invoice-issued.spec.ts`,
  22 tests) all still green. (Corrected from an earlier draft of this
  report, which mis-stated "5 suites, 35 tests" — that number wasn't
  reconciled against the actual diff. The diff itself adds 3 unit spec
  files / 17 unit tests, not 2 files / 13 tests as first reported before
  this fix, or 5/35 as first mis-claimed.)
- E2E (`jest --config ./test/jest-e2e.json --runInBand`,
  `src/notifications/booking-notifications.e2e-spec.ts` only): **1/1
  suite, 10/10 tests pass.**

Full-repo run (`jest --runInBand` / `jest --config ./test/jest-e2e.json
--runInBand`, no path filter), for context: at the time of the original
implementation, 4 unit suites and 9 e2e suites were failing repo-wide, all
traced to a shared-dev-DB schema drift unrelated to this task (see below).
By the time of this follow-up fix, a re-run showed the unit suite fully
green (25/25 suites) and the e2e suite down to 4 failing tests across 4
suites (`admin-billing`, `admin-users`, `admin-auth`,
`services/working-hours` — all 401/429/FK-constraint failures from
shared OTP-rate-limit and cleanup-ordering contention between concurrent
agents' e2e runs against the same DB/Redis, not from any code in this
task). Which suites fail changes between runs depending on what other
worktrees are doing against the shared instance at the time — this is
consistent with contention, not a regression. `src/notifications/*` has
never failed in any run.

`npx eslint "src/notifications/**/*.ts" --fix` run; only remaining lint
errors (`booking-email-params.util.ts`, the `pickLocalized` call) are the
same pre-existing `@typescript-eslint/no-unsafe-*` pattern eslint already
reports throughout the untouched codebase (verified on
`businesses.service.ts`) — a repo-wide `@rezerval/shared` type resolution
gap in the eslint TS project config, not something this task introduced
or can fix in scope.

## Concerns (environmental, not caused by this task)

The shared dev Postgres DB briefly had a migration
(`20260722050449_subscription_updated_at`, adding a NOT NULL
`Subscription.updatedAt` column) applied directly against the shared
instance by some other parallel agent/worktree, **not present in this
worktree's `prisma/migrations/` folder** at the time. That caused every
`Subscription` insert to hit `P2011: Null constraint violation on
updatedAt`, cascading into any business creation (auto-creates a
`Subscription`) and breaking unrelated suites across `src/billing/*`,
`src/bookings/bookings.e2e-spec.ts`, `src/staff/*`, `src/services/*`,
`src/payments/*`, `src/businesses/*`. This has since resolved itself (see
Tests above) — presumably the owning agent's migration synced or the
shared DB was reset. Did not attempt to fix it myself at the time — out
of this task's scope, and touching shared migrations mid-flight risks
conflicting with whoever owns that change.

Ongoing, lower-severity: the shared dev DB/Redis instance shows
intermittent e2e flakiness from concurrent agents' test runs contending
on the same tables/rate-limit keys (OTP request limits, FK-ordered
cleanup races) — different suites fail on different runs. Not something
this task can fix (it's about `admin`/`auth`/`services` fixtures, none of
which this task touches), flagging for whoever integrates branches to be
aware that a single full-suite run failing outside `src/notifications/`
is not necessarily a real regression — rerun to confirm.

## Commit

`feat(api): booking email notifications and 24h reminders` (original),
`fix(api): isolate reminder queue failures from booking flow` (code
review follow-up: try/catch around `queue.add`/`queue.remove`, 4 new
unit tests, this report's number corrections).
