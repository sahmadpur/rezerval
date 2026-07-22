# Task: API gap-fix -- enrich bookings/mine and auth/me payloads

## Scope

Exactly two additive API changes plus tests, per the customer-dashboard follow-up brief:

1. `GET /bookings/mine` items gain `businessPublicName`, `businessSlug`,
   `cancellationPolicyHours`, `serviceId` (kept), `serviceNameAz/Ru/En`,
   `staffName?` -- via a single Prisma query with `include`/`select` joins
   (no N+1).
2. `GET /auth/me`'s `user` object gains `phone`, `dateOfBirth` (ISO
   `YYYY-MM-DD` string or `null`), `gender` (string or `null`).

Did not touch `apps/web` or `src/reports/` (owned by parallel agents).

## Files changed

- `apps/api/src/bookings/bookings.service.ts`
  - Added `CustomerBookingDto` (extends `BookingResponseDto`) as the new
    `GET /bookings/mine` item shape -- local to this module, following the
    existing convention (see `OwnerBookingDto`) of not touching
    `@rezerval/shared` for task-local response shapes.
  - Added `toCustomerBookingDto()` mapper.
  - `getMine()` now does one `prisma.booking.findMany` with
    `include: { business: { select: {...} }, service: { select: {...} },
    staffMember: { select: { name: true } } }` -- single query, narrowly
    `select`ed so no FIN or other sensitive user field can leak onto this
    customer-facing list. Return type changed
    `BookingResponseDto[]` -> `CustomerBookingDto[]`.
- `apps/api/src/bookings/bookings.controller.ts`
  - `mine()` return type updated to `CustomerBookingDto[]`; import added.
- `apps/api/src/auth/auth.controller.ts`
  - `me()` now merges `phone`/`dateOfBirth`/`gender` from
    `req.session.user` (the full Prisma `User` row already loaded by
    `SessionGuard` -- see `SessionWithUser` -- so no extra DB query) onto a
    plain object spread of `req.user` (the frozen `SessionUser`). Comment
    explains why: `SessionUser` in `@rezerval/shared` is frozen to this
    task; the shared-type update carrying these fields into the typed
    contract is **deferred to the final pass**. Response JSON is additive
    (non-breaking) in the meantime. `dateOfBirth` is formatted
    `toISOString().slice(0, 10)` to match the `z.string().date()` shape
    used at registration (`YYYY-MM-DD`); `null` when unset.
- `apps/api/src/bookings/bookings.e2e-spec.ts` -- new tests under
  `GET /bookings/mine`:
  - `joins business/service/staff details onto each item in a single
    query (no N+1)` -- asserts exact `businessPublicName`, `businessSlug`,
    `cancellationPolicyHours`, `serviceNameAz/Ru/En`, `staffName` against
    DB rows for a seeded booking with staff assigned; also asserts no
    `fin`/`finEncrypted` property leaks onto the item.
  - `leaves the walk-in-less customer booking path unaffected (staffName
    null when no staff assigned)` -- books with no `staffId`, asserts
    `staffName` is `null` (not omitted, not erroring).
- `apps/api/src/auth/auth.e2e-spec.ts`:
  - Extended `registerUser()` helper to optionally pass `dateOfBirth`/`gender`.
  - `GET /me includes phone/dateOfBirth/gender when set on the user` --
    registers with all three, asserts exact values back (dateOfBirth as
    `1990-05-17`).
  - `GET /me returns null phone/dateOfBirth/gender when absent` --
    registers without dateOfBirth/gender, asserts `null` (not `undefined`,
    not omitted).

## TDD flow

1. Wrote the 4 new e2e tests first; confirmed RED (ran
   `jest --config ./test/jest-e2e.json --runInBand -t "GET /bookings/mine"`
   and `-t "GET /me"` -- 2 failures each, all on the new assertions,
   `undefined` where a joined/extra field was expected).
2. Implemented both changes.
3. Confirmed GREEN on the same targeted runs, then ran the full unit suite
   and full e2e suite.

## Verification

- `npx tsc --noEmit`: clean except two **pre-existing, out-of-scope**
  errors (unrelated `payments` provider spec `STORAGE_DIR` env-config
  type gap, and `@rezerval/shared` module resolution before `pnpm --filter
  @rezerval/shared build` -- built it once via `tsup` to unblock `tsc`;
  Jest itself uses a `moduleNameMapper` straight to `src/index.ts` so this
  never blocked the test runs).
- Unit suite (`npx jest --runInBand`, no real DB dependency): **23/23
  suites, 191/191 tests, green** -- deterministic, reproduced twice.
- Targeted e2e (`bookings.e2e-spec.ts`, `auth.e2e-spec.ts`,
  `google.e2e-spec.ts`, `admin-auth.e2e-spec.ts` -- i.e. every e2e file
  that touches booking/auth/session code this change could plausibly
  affect): **69/69 green**, reproduced twice in isolation.
- Full e2e suite (`npx jest --config ./test/jest-e2e.json --runInBand`,
  all 15 files): flaky, 3-7 failures per run, **always in
  `admin-billing.e2e-spec.ts`, `admin-users.e2e-spec.ts`, or
  `services.e2e-spec.ts`** -- files this task did not touch. Root-caused
  to shared dev-DB/Redis contention: `ls
  /Users/s.ahmadpur/Development/booking/.claude/worktrees/` shows ~24
  concurrent agent worktrees, several with fresh timestamps, all pointed
  at the same local Postgres/Redis. `admin-users.e2e-spec.ts` uses a
  **fixed, non-randomized** `ADMIN_EMAIL = 'admin@rezerval.az'` for
  admin-OTP login/session/disable assertions -- a classic collision point
  when another agent's suite runs the same fixture concurrently (401
  where 200 expected, 429 rate-limit-exhausted, one 500 on a
  `user.update` racing a row that another process's cleanup already
  deleted). Re-running the exact same failing file set in isolation
  reproduced the same class of failure with a *different* specific test
  failing each time -- consistent with cross-process contention, not a
  deterministic regression. None of the failures are in code this task
  touched, and none reference `bookings` or the `/auth/me` payload shape.

## Self-review / concerns

- `SessionUser` (in `@rezerval/shared`) is intentionally **not** updated
  to include `phone`/`dateOfBirth`/`gender` per the brief (frozen this
  pass). Any TypeScript caller that destructures `req.user` and expects
  those fields to be typed will not see them -- only the raw JSON gains
  them. Flagged in a controller comment. This is deferred work for the
  "final pass" per the task brief, not left silently undone.
- `CustomerBookingDto` is a new module-local type (not added to
  `@rezerval/shared`), following the existing precedent in this file
  (`OwnerBookingDto`) and in `businesses.service.ts`
  (`BusinessOwnerServiceDto` etc.) for response shapes this task's
  contract needs that aren't yet part of the shared cross-app types.
- Confirmed no other server-side consumer of `getMine()` or
  `BookingResponseDto[]` needed updating (grepped; only the controller
  calls it).
- Did not touch `apps/web` or `src/reports/`.
- The admin/services e2e flakiness above is a pre-existing shared-infra
  risk (fixed admin email fixture + shared rate-limit Redis across
  concurrently-running worktrees), not something this task's diff caused
  or can fix without touching out-of-scope files; noting it here as a
  known risk for whoever runs full e2e next during periods of heavy
  parallel-agent activity.
