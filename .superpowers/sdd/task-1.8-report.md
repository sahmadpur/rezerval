# Task 1.8: Admin 2FA + impersonation -- Report

## Status: COMPLETE

Worktree: `/Users/s.ahmadpur/Development/booking/.claude/worktrees/agent-adebb501a52aed1f9`
Branch: `worktree-agent-adebb501a52aed1f9`

## What was built

### `POST /auth/login/admin-otp`
- New file `apps/api/src/auth/admin-auth.controller.ts` (+ `admin-auth.schemas.ts`),
  registered in `AuthModule` (add-lines only edit to `auth.module.ts`).
- Checks the Redis `admin2fa:pending:<email>` flag written by `AuthService.login()`
  (Task 1.6) -- 401 if absent.
- Verifies+consumes the `ADMIN_2FA` OTP via the existing `OtpService`. Wrong/expired
  code -> 401, and the pending flag is intentionally left in place (not deleted) so a
  client can retry with the correct code -- only a *successful* verification deletes
  the flag (single-use).
- Issues a session via `SessionService.issue(user.id, false)` -- always 24h;
  `rememberMe` is not part of the request schema, so a client sending it is a silent
  no-op (zod strips unknown keys by default).
- Audits `auth.admin_login` (actorId = the admin's own id).

### `/admin/*` (new `AdminModule`: `apps/api/src/admin/`)
- `admin-users.controller.ts` + `admin-users.service.ts` + `admin-users.schemas.ts`
  + `admin.module.ts` + `guards/deny-impersonated.guard.ts`.
- `POST /admin/users` -- creates any user, including `ADMIN` (the only path that
  can). `password` optional (omit -> OTP-login-only account). Audits
  `admin.user.create`.
- `PATCH /admin/users/:id` -- partial edit of fullName/phone/roles/preferredLanguage/
  isDisabled. A transition to `isDisabled: true` also calls
  `SessionService.revokeAllForUser` and is audited as `admin.user.disable`;
  any other edit is audited `admin.user.update`.
- `GET /admin/users?query=&role=&page=` -- 20/page, `query` matches email/fullName
  substring case-insensitively (Prisma `contains` + `mode: 'insensitive'`), `role`
  filters via `roles: { has: role }`.
- `POST /admin/impersonate/:userId` -- issues a NEW session for the target with
  `impersonatedByAdminId` set (admin's own session row untouched), sets it as the
  response cookie, returns `{ user, impersonatedBy }`. Refuses (403) to impersonate
  a user whose roles include `ADMIN`. Audits `admin.impersonate.start`.
- `POST /admin/impersonate/exit` -- the one `/admin/*` route reachable by an
  impersonated (non-admin) session: only guarded by `SessionGuard` (not
  `RolesGuard`/`DenyImpersonatedGuard`, and registered before the dynamic
  `impersonate/:userId` route so Express doesn't swallow it as a param). 400 if the
  current session isn't impersonated. On success: revokes the impersonated session,
  issues a fresh one for the original admin, sets the cookie, audits
  `admin.impersonate.exit`.
- **Guard rule**: every other `/admin/*` route is `@UseGuards(SessionGuard,
  RolesGuard, DenyImpersonatedGuard)` + `@Roles('ADMIN')`. `DenyImpersonatedGuard`
  (new, in `admin/guards/`) throws 403 whenever `req.session.impersonatedByAdminId`
  is set, independent of `RolesGuard` -- this is the belt-and-braces check the brief
  calls out (in practice `RolesGuard` alone already blocks a non-admin impersonated
  session; the dedicated guard covers the case a session ends up impersonated *and*
  admin-rolled). Verified directly in the e2e suite by hand-issuing such a session
  via `SessionService.issue(adminId, false, 'other-admin-id')` and hitting
  `GET /admin/users`.
- `GET /auth/me` already returned `impersonatedBy` from `req.session
  .impersonatedByAdminId` (pre-existing `AuthController.me()`, Task 1.6) -- no
  change needed there.

### Wiring (add-lines only, as scoped)
- `apps/api/src/auth/auth.module.ts`: added `AdminAuthController` import +
  controller registration.
- `apps/api/src/app.module.ts`: added `AdminModule` import + module registration.

## Tests

- New: `apps/api/src/auth/admin-auth.e2e-spec.ts` (4 tests) -- full password->OTP->
  session flow incl. cookie working on `/admin/users`; no-pending-flag 401;
  wrong-code 401 without consuming the flag; always-24h even with `rememberMe: true`
  sent.
- New: `apps/api/src/admin/admin-users.e2e-spec.ts` (12 tests) -- create user
  (incl. second admin), 401/403 access control, list pagination/filtering, PATCH
  edit + audit, disable kills sessions (`/auth/me` -> 401) + audit, full
  impersonate -> `/me` swap+`impersonatedBy` -> 403 on `/admin/users` -> exit ->
  restored admin + audit rows for start/exit, cannot-impersonate-admin (403),
  exit-without-impersonating (400), and the direct
  `DenyImpersonatedGuard` belt-and-braces test described above.
- RED confirmed first (14 failures, all 404s) before any implementation, then GREEN.
- Final run: `pnpm --filter api test` -> **55/55 unit tests pass**.
  `npx jest --config ./test/jest-e2e.json --runInBand` -> **28/28 e2e tests pass**
  (3 suites: `auth.e2e-spec.ts` pre-existing + the 2 new ones above).
- `npx tsc --noEmit` clean; `npx eslint "src/**/*.ts"` clean (0 errors).

## DB hygiene (shared dev Postgres)

- All new e2e specs scope cleanup to rows they created: test users matched by a
  unique email domain (deleted in `afterAll`), and admin-owned Session/OtpCode/
  AuditLog rows scoped by `createdAt >= testStartedAt` so a concurrently-running
  suite isn't clobbered.
- Verified post-run: 0 leftover `*-e2e-test*` users, 0 leftover Session rows,
  seeded `admin@rezerval.az` still present, `isDisabled: false`, roles `['ADMIN']`
  unchanged.
- `packages/shared` had no `dist/` in this worktree (fresh clone), which made
  `tsc`/`nest build` fail on `Cannot find module '@rezerval/shared'` even for
  pre-existing files (jest itself was unaffected -- its `moduleNameMapper` points
  straight at `src/index.ts`). Ran `packages/shared`'s own `tsup` build to produce
  `dist/` locally; `dist/` is gitignored and no source file under `packages/shared`
  was touched.

## Concerns / notes for the controller

1. **e2e parallelism risk (pre-existing, not introduced here)**: all three
   `*.e2e-spec.ts` files (`auth`, `admin-auth`, `admin-users`) call
   `redis.flushall()` in `beforeEach` against the same real dev Redis instance.
   If `test:e2e` is ever run without `--runInBand` (the default `jest` behavior
   with multiple workers), two spec files running concurrently could flush each
   other's in-flight rate-limit counters / pending-2FA flags and flake. I ran
   everything with `--runInBand` for verification and it's fully green; the
   `package.json` `test:e2e` script itself (not owned by this task) doesn't pass
   `--runInBand`. Worth a follow-up if CI runs `test:e2e` with default
   parallelism.
2. `admin.user.disable`/`admin.user.update` audit `metadata` stores the raw PATCH
   body (whatever fields were sent), not a diff -- adequate for the brief's
   ask but not a full before/after audit trail.
3. No restriction added against an admin disabling their own account or
   impersonating a disabled user -- neither was in the endpoint contract, so left
   unimplemented (YAGNI) rather than guessed at.

## Files touched

- New: `apps/api/src/auth/admin-auth.controller.ts`,
  `apps/api/src/auth/admin-auth.schemas.ts`,
  `apps/api/src/auth/admin-auth.e2e-spec.ts`,
  `apps/api/src/admin/admin-users.controller.ts`,
  `apps/api/src/admin/admin-users.service.ts`,
  `apps/api/src/admin/admin-users.schemas.ts`,
  `apps/api/src/admin/admin.module.ts`,
  `apps/api/src/admin/guards/deny-impersonated.guard.ts`,
  `apps/api/src/admin/admin-users.e2e-spec.ts`
- Modified (add-lines only): `apps/api/src/auth/auth.module.ts`,
  `apps/api/src/app.module.ts`

## Post-review fix: `fix(api): make user-disable atomic with session revocation`

Reviewer flagged one Important issue, both addressed:

1. **Atomicity** (`apps/api/src/admin/admin-users.service.ts`, `updateUser`): the
   `isDisabled: true` path previously ran `prisma.user.update` then
   `sessions.revokeAllForUser` as two independent awaited calls -- a crash between
   them would leave a disabled user with live sessions. Fixed by building the
   update as a lazy `PrismaPromise` and, on the disabling branch, running it
   together with `prisma.session.deleteMany({ where: { userId } })` inside a
   single batch `this.prisma.$transaction([...])` (same delete
   `SessionService.revokeAllForUser` performs internally -- inlined here with a
   comment explaining why, since `SessionService` has no transaction-aware
   variant to hand in). `audit.log()` still runs after the transaction commits
   (best-effort, explicitly commented as intentionally outside it).
2. **Duplicated `clientIp()`**: extracted into new
   `apps/api/src/auth/util/client-ip.ts`, imported by both
   `admin-auth.controller.ts` and `admin-users.controller.ts`. (Confirmed
   `auth.controller.ts`, Task 1.6's file, had no existing shared util -- its own
   private copy was left untouched since it's outside this task's file
   ownership and the reviewer only called out the two files this task added.)
3. **New e2e test**: `PATCH /admin/users/:id` on a non-existent id -> 404
   (`admin-users.e2e-spec.ts`, "returns 404 for a non-existent user"). The
   existing disable test (sessions gone + user disabled) was already present
   and stayed green throughout.

Verification after the fix: `npx jest --runInBand` -> 55/55 unit tests;
`npx jest --config ./test/jest-e2e.json --runInBand` -> **29/29 e2e tests** (up
from 28, the new 404 test). `tsc --noEmit` and `eslint "src/**/*.ts"` both clean.
DB re-checked clean (0 leftover e2e-test users/sessions, seeded admin intact).

Commit: `fix(api): make user-disable atomic with session revocation`
