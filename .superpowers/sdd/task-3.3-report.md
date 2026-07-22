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
- Tests: `templates/booking-templates.spec.ts` (render smoke tests, all
  locales), `reminder.processor.spec.ts` (fires for CONFIRMED, skips
  non-CONFIRMED, dedupes — real Postgres, no Redis needed since
  `.process()` is called directly), `booking-notifications.e2e-spec.ts`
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

- **`reminderJobId` is `reminder:<bookingId>:job`, not `reminder:<bookingId>`.**
  BullMQ's `Job.validateOptions` throws `Custom Id cannot contain :` for a
  custom `jobId` with exactly one colon (a compatibility carve-out only
  allows 0 or exactly-3 colon-separated segments, for legacy repeatable-job
  ids). Discovered via a failing e2e test, not by inspection. Kept the
  same stable/derived/human-readable intent, just 3 segments instead of 2.
- Reminder scheduling delay is computed via the injected `CLOCK`
  (`remindAt.getTime() - clock.now().getTime()`), so it's exactly
  deterministic in tests and skips (no job) when `<= 0` (booking <24h out).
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

- Unit (`jest --runInBand`, includes `.spec.ts` only, excludes
  `.e2e-spec.ts`): **20/24 suites, 172/196 tests pass.** All 4 failing
  suites are pre-existing `src/billing/*` suites unrelated to this task
  (see Concerns below) — nothing in `src/notifications/` or this task's
  files fails. My own new/touched suites: 5 suites, 35 tests, all green.
- E2E (`jest --config ./test/jest-e2e.json --runInBand`): **6/15 suites,
  86/184 tests pass.** `src/notifications/booking-notifications.e2e-spec.ts`
  (10/10) is green. The 9 failing suites are pre-existing, same root cause
  as above, and include `bookings.e2e-spec.ts` (Task 3.2's own suite) —
  confirmed by inspection that every failure there is `POST /businesses`
  returning 500, nothing related to `BOOKING_NOTIFICATIONS`.
- `npx eslint "src/notifications/**/*.ts" --fix` run; only remaining
  lint errors (`booking-email-params.util.ts`, the `pickLocalized` call)
  are the same pre-existing `@typescript-eslint/no-unsafe-*` pattern
  eslint already reports throughout the untouched codebase (verified on
  `businesses.service.ts`) — a repo-wide `@rezerval/shared` type
  resolution gap in the eslint TS project config, not something this task
  introduced or can fix in scope.

## Concerns (environmental, not caused by this task)

The shared dev Postgres DB has a migration
(`20260722050449_subscription_updated_at`, adding a NOT NULL
`Subscription.updatedAt` column, applied 2026-07-22 05:05 UTC) that is
**not present in this worktree's `prisma/migrations/` folder** (only 2
local migrations exist). Some other parallel agent/worktree applied it
directly against the shared instance. Because the column exists in the
live DB but not in this branch's Prisma schema, every `Subscription`
insert now hits `P2011: Null constraint violation on updatedAt` — this
cascades to any business creation (auto-creates a `Subscription`), which
in turn breaks unrelated suites across `src/billing/*`,
`src/bookings/bookings.e2e-spec.ts`, `src/staff/*`, `src/services/*`,
`src/payments/*`, `src/businesses/*`. Verified this is 100%
pre-existing/environmental: none of the affected files are ones this task
touched, and `prisma migrate status` reports "up to date" (it only checks
local→DB, not DB→local) so nothing in normal setup would have surfaced it
earlier. Did not attempt to fix — out of this task's scope, and touching
shared migrations mid-flight risks conflicting with whoever owns that
change. Flagging for whoever integrates branches to make sure the missing
migration file lands (or gets superseded) before merge.

## Commit

`feat(api): booking email notifications and 24h reminders`
