# Task 2.2 Report: Services, staff, working-hours management

## Status: DONE

## Branch / commit
Worktree branch: `worktree-agent-a8dd438d3f624dbfb`
Commit: `feat(api): services, staff, working hours management` (see `git log -1` on this branch).

## Scope delivered

### `apps/api/src/services/` (new module)
- `services.schemas.ts` — `serviceCreateSchema` (= shared `serviceSchema`), `serviceUpdateSchema` (`.partial().strict()`, so an attempt to smuggle e.g. `isActive` through PATCH is a 400).
- `services.service.ts` — `ServicesService`: `create`, `update`, `remove`.
  - `remove()`: 404 if the service isn't owned by the caller's business. If the service is currently `isActive` and is the business's only active service (`count(isActive:true) <= 1`), throws 409 before touching anything. Otherwise: if the service has any `Booking` rows, soft-delete (`isActive:false`); else hard `delete`.
- `services.controller.ts` — `POST /services`, `PATCH /services/:id`, `DELETE /services/:id`, all `@UseGuards(SessionGuard, OwnerGuard)`.
- `working-hours.schemas.ts` / `working-hours.service.ts` / `working-hours.controller.ts` — `PUT /working-hours`. **Design choice** (brief left this open): put it in `services/` rather than a separate module — there's no other scheduling-settings surface yet, so a dedicated module would just be one controller/service pair with nowhere else to grow. Documented in the module's docblock; revisit if a broader "scheduling settings" area appears later.
  - `WorkingHoursService.replace()`: validates all `staffOverrides[].staffId` belong to the caller's business (400, nothing written, if not) *before* opening a transaction; then in one `$transaction`, deletes+recreates business-level rows (`staffId: null`) and, per override entry, deletes+recreates that staff member's rows. A `staffId` repeated across multiple override entries: last entry wins (documented in code).
  - Row-level validation (weekday range, `startMin < endMin`, break-inside-window) is enforced entirely by the shared `workingHoursSchema` inside `ZodValidationPipe`, which runs *before* the handler — an invalid row 400s with zero DB writes, trivially satisfying "nothing changed" for that class of error.
- `services.module.ts` — imports `PrismaModule`, `AuthModule`, `AuditModule`; re-provides `OwnerGuard` (see below) as its own instance.

### `apps/api/src/staff/` (new module)
- `staff.schemas.ts` — `staffCreateSchema { name, serviceIds }`, `staffUpdateSchema { name?, serviceIds? }` (both optional; a *present* `serviceIds`, including `[]`, means full replace, not merge).
- `staff.service.ts` — `StaffService`: `create`, `update`, `remove`.
  - `assertServicesOwned()`: dedupes the input `serviceIds`, counts matching `Service` rows scoped to `businessId`; mismatch → 400. Applied on create always, and on update only when `serviceIds` is present.
  - `update()`: full replace of `StaffService` links inside a transaction (`deleteMany` then `createMany`) whenever `serviceIds` is given; `name` updated independently and only if given.
  - `remove()`: 404 if not owned; soft-delete (`isActive:false`) if the staff member has any `Booking` rows, else hard `delete` (StaffService rows cascade via the Prisma schema's `onDelete: Cascade`). No "last active staff" guard — brief's guard language ("cannot deactivate/delete the last active X") only appears under the services contract, not staff.
- `staff.controller.ts` — `POST /staff`, `PATCH /staff/:id`, `DELETE /staff/:id`.
- `staff.module.ts` — same import/provider shape as `services.module.ts`.

### `OwnerGuard` reuse
`BusinessesModule` (Task 2.1) declares `OwnerGuard` as a provider but does not `export` it, and it's not this task's file to modify. `OwnerGuard`'s only dependency is `PrismaService` (global module), so both new modules import the class directly (`from '../businesses/guards/owner.guard'`) and re-provide it as their own instance — stateless, no DI conflict, no cross-task file edits needed.

### `apps/api/src/app.module.ts`
Added `ServicesModule` and `StaffModule` to the `imports` array (2-line + 2-import addition, no other changes).

### `.env.example`
Unchanged — no new env vars introduced.

## Tests (TDD)

Wrote 3 new e2e spec files first (confirmed RED — all failing with 404 since routes didn't exist), then implemented until GREEN:

- `apps/api/src/services/services.e2e-spec.ts` (7 tests): create/list, PATCH partial update, hard-delete (no bookings, row gone), soft-delete (has booking, `isActive:false`, row remains), 409 on deleting the last active service, 404 cross-business (PATCH+DELETE), 401/403 guard checks.
- `apps/api/src/staff/staff.e2e-spec.ts` (8 tests): create with linked services, 400 on cross-business `serviceIds`, PATCH full-replace of links (asserted against `StaffService` rows directly), PATCH name-only leaves links untouched, hard-delete (no bookings, row+links gone), soft-delete (has booking), 404 cross-business, 401/403.
- `apps/api/src/services/working-hours.e2e-spec.ts` (5 tests): PUT twice replaces business-level rows (counts+values), staff-override rows replace independently of business-level rows, invalid break-outside-window row → 400 with prior hours intact, foreign `staffId` in `staffOverrides` → 400 with prior hours intact, 401/403.

No new unit-test files: existing precedent (`businesses/` module) only adds standalone `.spec.ts` files for pure-logic utilities (slug, subscription-window); these two modules are thin CRUD around Prisma with no comparable pure-logic units, so e2e coverage is the primary suite, matching that precedent.

## Final verification (all run from the worktree, against the shared dev Postgres/Redis)
- `pnpm exec eslint` (scoped to new files + `app.module.ts`) — 0 errors after `--fix` (whitespace/prettier only).
- `npx tsc --noEmit` — clean (required `pnpm --filter @rezerval/shared build` first; `packages/shared/dist` isn't committed and `tsc`, unlike the Jest moduleNameMapper, resolves `@rezerval/shared` via its built output — pre-existing project quirk, unrelated to this task).
- Unit tests (`npx jest --runInBand`): **13 suites / 112 tests passed**.
- E2E tests (`npx jest --config ./test/jest-e2e.json --runInBand`): **9 suites / 88 tests passed** (includes the 3 new files: 20 new tests).
- Verified no stray rows left in the shared dev DB under the 3 new test email domains (`services-e2e-test.*`, `staff-e2e-test.*`, `working-hours-e2e-test.*`) after the run.

## Concerns / follow-ups for reviewers
1. **DELETE response shape** isn't specified by the brief. Chose `{ id, isActive, deleted }` (200) for both services and staff, consistently. Frontend/other consumers should confirm this is workable.
2. **`serviceUpdateSchema` is `.strict()`** (rejects unknown fields, e.g. `isActive`) to mirror the `businessSettingsUpdateSchema` precedent in `businesses.schemas.ts`. `staffUpdateSchema` is *not* `.strict()` (no analogous "restricted field" concern there — only `name`/`serviceIds` exist on staff). Worth a second look if consistency across both is preferred.
3. **`OwnerGuard` duplication**: it's provided fresh in 3 modules now (`BusinessesModule`, `ServicesModule`, `StaffModule`). Stateless so functionally fine, but if a 4th consumer shows up, exporting it from `BusinessesModule` once would be cleaner — left alone here to avoid touching an already-merged task's file.
4. No "last active staff member" guard exists (only services has one, per the brief's literal wording) — flag if that was actually intended for staff too.

## Review fix: true full-state replace for `PUT /working-hours`

**Reviewer finding**: the initial implementation only replaced `businessHours` and each `staffId` *present* in `staffOverrides`. A `staffId` with a prior override that was *omitted* from a later PUT kept its stale rows forever — not a real full-state replace, which the settings UI (assembling the whole payload every save) requires.

**Fix** (`apps/api/src/services/working-hours.service.ts`, inside the existing `$transaction`): after replacing `businessHours` and before the per-override loop, added

```ts
const uniqueStaffIds = [...new Set(staffIds)];
await tx.workingHours.deleteMany({
  where: {
    businessId,
    staffId: { not: null, notIn: uniqueStaffIds },
  },
});
```

This deletes every staff-level row for the business whose `staffId` isn't present anywhere in this request's `staffOverrides` — including the `staffOverrides: []` case (`notIn: []` matches everything, so all staff-level rows for the business are cleared). The subsequent per-override `deleteMany`+`createMany` loop is unchanged and still handles the `{staffId, hours: []}` case identically (clears that staff's rows, writes nothing back).

**Minor cleanup**: `services.controller.ts`, `working-hours.controller.ts`, `staff.controller.ts` now import the shared `clientIp()` helper from `apps/api/src/auth/util/client-ip.ts` (added to the codebase after this task's initial pass) instead of each redeclaring its own local copy. Note: `businesses.controller.ts` (Task 2.1, already merged) still has its own local `clientIp()` — left untouched, not this task's file.

**New e2e tests**:
- `apps/api/src/services/working-hours.e2e-spec.ts`:
  - `'true full-state replace: a staffId with a prior override that is omitted from a later PUT has its rows deleted (falls back to business hours)'` — PUT with an override for staff A, then PUT that omits A entirely → A's rows gone, business rows match the second payload exactly.
  - `` `'staffOverrides: []' clears every staff-level override for the business, leaving only businessHours'` `` — two staff members with overrides, then `staffOverrides: []` → both cleared, businessHours untouched.
  - Existing `'replaces per-staff override hours atomically, independent of businessHours'` test (per-entry replace, `staffId` present in both PUTs) re-verified green after the fix — unchanged behavior.
- `apps/api/src/services/services.e2e-spec.ts`:
  - `'soft-deletes when the only booking is CANCELLED (ANY booking, not just active ones, forces soft-delete)'` — documents that the soft/hard-delete decision counts *any* `Booking` row regardless of `status`, including `CANCELLED_BY_CUSTOMER`, since booking history must keep pointing at a real `Service` row.

**Final verification** (worktree `worktree-agent-a8dd438d3f624dbfb`, against shared dev Postgres/Redis):
- `eslint` (scoped to changed files) — 0 errors after `--fix` (prettier-only).
- `npx tsc --noEmit` — clean.
- Unit tests: **13 suites / 112 tests passed** (unchanged — fix + new tests are e2e-only).
- E2E tests: **9 suites / 91 tests passed** (88 → 91: +3 new tests — 2 in working-hours, 1 in services).
- No stray rows left under the 3 test email domains after the run.

Commit: `fix(api): working-hours PUT clears omitted staff overrides`
