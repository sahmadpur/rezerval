# Task 5.3: Admin dashboard + platform stats — Report

## Status: DONE

Branch: `worktree-agent-a2666bcb64eb455cd` (isolated worktree at
`/Users/s.ahmadpur/Development/booking/.claude/worktrees/agent-a2666bcb64eb455cd`).

## Summary

Implemented `GET /admin/stats?month=YYYY-MM` and `GET /admin/audit` on the
API, plus the admin dashboard, users, and audit pages on the web app, with a
light shared nav across all four admin pages (dashboard/users/billing/audit).

## API

### New files
- `apps/api/src/admin/admin-stats.schemas.ts` — `statsQuerySchema` (`month`
  optional, `YYYY-MM`), `listAuditQuerySchema` (`page`/`action`/`actor`).
- `apps/api/src/admin/admin-stats.service.ts` — `AdminStatsService.getStats()`.
- `apps/api/src/admin/admin-stats.controller.ts` — `GET /admin/stats`,
  `ADMIN_GUARDS` (`SessionGuard`, `RolesGuard`, `DenyImpersonatedGuard`) + `@Roles('ADMIN')`.
- `apps/api/src/admin/admin-audit.service.ts` — `AdminAuditService.list()`.
- `apps/api/src/admin/admin-audit.controller.ts` — `GET /admin/audit`, same guard stack.
- `apps/api/src/admin/admin-stats.service.spec.ts` — 8 unit tests against the
  real dev DB (mirrors `InvoicingService`'s fixture/purge pattern), diff-based
  assertions (baseline vs. after-fixture) so they're robust to whatever else
  is already in the shared DB.
- `apps/api/src/admin/admin-stats.e2e-spec.ts` — 5 e2e tests: guard
  rejection (401/403), default-month + full shape, explicit/malformed
  month, audit pagination + action-prefix/actor filters.

### Modified
- `apps/api/prisma/schema.prisma` — added `Subscription.updatedAt DateTime
  @updatedAt` (new migration `20260722050449_subscription_updated_at`,
  backfilled via `DEFAULT CURRENT_TIMESTAMP` then dropped). This is what
  makes churn's LOCKED-subscription approximation possible — `Subscription`
  had no `updatedAt` before this task, unlike `Business`/`User`/`Booking`.
- `apps/api/src/admin/admin.module.ts` — registered the two new
  controllers/services.

### Contract implementation notes
- **MRR**: sum over subscriptions `status IN (ACTIVE, GRACE)` (test
  accounts excluded) of `invoiceAmount(plan, discountPercent, inTrial:
  false)` (reused from `billing-math.ts`, Decimal-exact), formatted
  `.toFixed(2)`. Not month-scoped — it's a "right now" snapshot, like
  `businessesByStatus`/`businessesByPlan` (no history table to reconstruct a
  past month's snapshot from — documented in the service's doc comment).
- **Churn** (approximated, documented in `AdminStatsService.getStats`'s doc
  comment): `count(status=LOCKED AND updatedAt IN [monthStart, monthEnd))
  + count(Business.status=DISABLED AND updatedAt IN [monthStart,
  monthEnd))`, both excluding test accounts. Can over-count (a business
  disabled the same month its subscription locked counts twice) and can
  misattribute if the row was touched again for an unrelated reason —
  flagged as worth revisiting if a real status-history table is ever added.
- **invoiceStatusBreakdown**: invoices with `periodStart` in `[monthStart,
  monthEnd)` (Asia/Baku calendar month), grouped by status, test accounts
  excluded via the `subscription.business.isTestAccount` relation filter.
- **isTestAccount exclusion**: applied to every query independently (not a
  shared pre-filter) — verified by a dedicated unit test that plants a test
  business in every bucket (DISABLED status, LOCKED subscription in-month,
  ACTIVE subscription contributing to MRR, PAID invoice in-month) and
  asserts zero delta across all five response fields.
- `AdminAuditService`: `AuditLog.actorId` is a plain string column (not a
  Prisma relation to `User` — intentional, so an audit row survives user
  deletion), so actor email is resolved via a second batched query, and the
  `actor` filter matches either a raw user id (exact) or email/fullName
  (substring, resolved to a set of ids first).

## Web

### New
- `apps/web/src/components/admin/admin-nav.tsx` — light nav strip
  (Dashboard/Users/Billing/Audit), added to all four admin pages; existing
  billing page's own layout (`AdminBillingTabs`) was left untouched, nav
  placed above it in the page wrapper only.
- `apps/web/src/app/[locale]/admin/page.tsx` + `admin-dashboard.tsx` — stat
  cards (MRR, churn, businesses by status, businesses by plan), invoice
  status mini-table, prev/next month picker (client-side re-fetch of
  `/admin/stats?month=...`).
- `apps/web/src/app/[locale]/admin/users/page.tsx` +
  `admin-users-tab.tsx` + `create-user-dialog.tsx` — search + role filter
  over `GET /admin/users`, disable/enable via `PATCH /admin/users/:id`
  (optimistic row update), create-user dialog (`POST /admin/users`) with a
  visible warning when `ADMIN` role is checked.
- `apps/web/src/app/[locale]/admin/audit/page.tsx` + `admin-audit-tab.tsx`
  — paginated table (`dd.MM.yyyy HH:mm` via new `formatDdMmYyyyHm` in
  `lib/format.ts`), actor + action-prefix filters.
- Tests: `admin-dashboard.test.tsx` (4 tests, stat cards render a fixture
  DTO incl. zero-count buckets), `admin-users-tab.test.tsx` (3 tests,
  disable/enable buttons PATCH the right body against a mocked fetch, plus
  empty state).
- Messages: `admin.nav`, `admin.businessStatus`, `admin.dashboard`,
  `admin.users` (incl. `admin.users.createDialog`), `admin.audit` added to
  all three locale files (`az`/`ru`/`en`) with real translations, not
  placeholders.

### Modified
- `apps/web/src/components/admin/types.ts` — added `AdminStatsDto`,
  `AdminUserDto`/`AdminUserListResponse`, `AdminAuditListItem`/Response`,
  `BusinessStatus`.
- `apps/web/src/lib/format.ts` — added `formatDdMmYyyyHm`.
- `apps/web/src/app/[locale]/admin/billing/page.tsx` — added `<AdminNav
  active="/admin/billing" />` above the existing `AdminBillingTabs`; no
  restructuring.

## Verification

- API unit (`pnpm --filter api test` / `jest --runInBand`): 23 suites, 191
  tests, all green (includes the 8 new `admin-stats.service.spec.ts` tests).
- API e2e (`jest --config test/jest-e2e.json --runInBand`): 15 suites, 179
  tests, all green (includes the 5 new `admin-stats.e2e-spec.ts` tests).
- Web unit (`vitest run`): 17 files, 46 tests, all green (includes the 7
  new admin tests).
- `npx tsc --noEmit` (web): clean.
- `npx eslint` (web, admin dirs + format.ts): clean.
- `npx next build`: succeeds; `/admin`, `/admin/users`, `/admin/billing`,
  `/admin/audit` all registered as dynamic routes.
- API `tsc --noEmit` has one pre-existing, unrelated failure in
  `payments/providers/placeholder-azbank.provider.spec.ts` (missing
  `STORAGE_DIR` in a mock `APP_CONFIG`) — not touched by this task, not in
  scope, and doesn't affect `jest` (ts-jest uses per-file isolated
  transpilation, not a whole-project check).

## Self-review / concerns

1. **Schema change** (`Subscription.updatedAt`): additive, backward
   compatible, migration tested against the shared dev DB. Only risk is a
   merge conflict in `schema.prisma` against other in-flight tasks' schema
   edits — none observed in this worktree's Stage-4/3.2 merges, but worth a
   second look at merge time.
2. **MRR/businessesByStatus/businessesByPlan are current-snapshot, not
   month-scoped** — this was a judgment call given no history table exists;
   documented explicitly in the service's doc comment and mirrors the only
   internally-consistent reading of the brief's resolution text (which only
   specifies month-scoping for `invoiceStatusBreakdown` and churn).
3. **Churn double-counting**: a business whose subscription both entered
   LOCKED and was separately DISABLED in the same month counts twice.
   Documented as an accepted approximation; flagged for revisit if a real
   status-history table is added later.
4. Did not add a "Businesses" admin page (not in this task's file list —
   `/admin/businesses` browsing wasn't requested; `admin-invoices`/business
   creation already exist under `/admin/billing` from Task 4.5).
