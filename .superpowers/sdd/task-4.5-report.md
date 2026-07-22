# Task 4.5: Billing UI (web) — Report

## Status: DONE

Worktree branch: `worktree-agent-a233a8d7cf8b63536`

## Files created

**Owner-facing billing (`apps/web/src/components/billing/`)**
- `trial-banner.tsx` — reusable presentational `TrialBanner({ subscription, billingHref? })`: renders nothing for `ACTIVE` (or `TRIAL` with null banner fields, i.e. trial technically elapsed but the daily batch hasn't caught up yet), a blue info banner for `TRIAL` (`{months} free months left. First payment: {amount} on {date}`), a yellow warning + optional "pay now" CTA link for `GRACE`, a prominent red banner + reactivation-info CTA for `LOCKED`. `billingHref` is omitted when already mounted on the billing page itself, and passed as `/business/billing` when mounted on the dashboard.
- `trial-banner.test.tsx` — 5 tests: trial variant w/ interpolation, TRIAL-with-null-fields renders nothing, grace variant + CTA href, locked variant + CTA, ACTIVE renders nothing.
- `status-badge.tsx` — shared colored status pill for both `SubscriptionStatus` and `InvoiceStatus` (discriminated `{kind, status}` prop), localized via `billing.status.{subscription,invoice}.*`.
- `plan-card.tsx` — current plan, price, `StatusBadge`, `pendingPlan` note ("switches to X on dd.MM.yyyy" computed from `currentPeriodEndIso`), "Change plan" button opening `ChangePlanDialog`; updates local subscription state optimistically via `onSubscriptionChange` callback after a successful plan change.
- `change-plan-dialog.tsx` — radio-card STANDARD/PREMIUM dialog, `POST /billing/change-plan { plan }`. A 404 (endpoint not deployed in a given environment — it lands via a parallel task) is treated as a graceful "coming soon" toast rather than an error. The stateful body only mounts while `open` is true (no reset-`useEffect`, satisfies the `react-hooks/set-state-in-effect` lint rule and gives a fresh `selected = currentPlan` on every re-open for free).
- `change-plan-dialog.test.tsx` — 2 tests: posts `{ plan: "PREMIUM" }` to `/billing/change-plan` after selecting it, and treats 404 as coming-soon (no error toast, `onChanged` not called).
- `invoice-table.tsx` — invoice table (number, period `dd.MM.yyyy – dd.MM.yyyy`, plan, amount `XX.XX AZN`, VAT%, `StatusBadge`, PDF download anchor to `${API_BASE_URL}/billing/invoices/:id/pdf` opened in a new tab with credentials, "Pay" button on `UNPAID`/`OVERDUE`). Pay posts to `/billing/invoices/:id/pay`; on success navigates to the returned `redirectUrl`; on `503 PAYMENT_NOT_AVAILABLE` opens a placeholder dialog ("online payment isn't available yet — contact us or bank transfer").
- `invoice-table.test.tsx` — 2 tests: 503 → placeholder dialog shown with exact message text; PAID invoice renders no Pay button.
- `billing-page-client.tsx` — client orchestrator: `TrialBanner` (no `billingHref`, already on the page) + `PlanCard` + `InvoiceTable`, holding `subscription` state for the plan-card's optimistic update.

**Admin billing (`apps/web/src/components/admin/`)**
- `types.ts` — local `AdminInvoiceListItem`/`AdminInvoiceListResponse` types mirroring `apps/api/src/admin/admin-billing.service.ts`'s `AdminInvoiceListItem`/`listInvoices` return shape exactly (not part of `@rezerval/shared` — an admin-only projection). Note `amountAzn` is a *string* here (API already formats it), unlike the owner-facing `InvoiceDto.amountAzn: number`.
- `admin-invoices-tab.tsx` — status filter `Select` (client-refetches page 1 on change), paginated table (business name, number, amount, status badge, issued date, actions), mark-paid/void row actions (shown only for `UNPAID`/`OVERDUE`) each behind an `AlertDialog` confirm, prev/next pagination.
- `admin-subscription-tools-tab.tsx` — two bare "paste an id, submit" forms (extend-trial: subscription id + months 1–12; discount: subscription id + percent 0–100) — deliberately no search/lookup UI per the brief's "pragmatic MVP admin UX" framing.
- `admin-create-business-tab.tsx` — react-hook-form + zod (local schema built from `@rezerval/shared`'s `emailSchema`/`voenSchema`/`legalFormSchema`/`businessCategorySchema`/`planSchema` — mirrors `apps/api`'s `createAdminBusinessSchema` exactly since that schema itself lives in `apps/api`, not the shared package). Reuses the existing `business.register.businessLegal.*` and `business.register.policiesPlan.plan*` message keys for category/legal-form/plan option labels (DRY — avoids re-translating the same 8+3+2 enum labels). `withTrial`/`isTestAccount` switches. 409 → "this user already owns a business" toast.
- `admin-billing-tabs.tsx` — Tabs orchestrator (Invoices / Subscription tools / Create business), same horizontal-scroll `TabsList` pattern as `business-settings-tabs.tsx`.

**Pages**
- `apps/web/src/app/[locale]/business/billing/page.tsx` — server-gated (redirect `/login` if no session, redirect `/dashboard` on 401/403 from `GET /billing/subscription` + `GET /billing/invoices`), same pattern as `business/settings/page.tsx`.
- `apps/web/src/app/[locale]/admin/billing/page.tsx` — server-gated ADMIN (redirect `/login` if no session, redirect `/dashboard` if `!roles.includes("ADMIN")` or on 401/403 from `GET /admin/invoices?page=1`). First admin web page in the app — no prior admin UI convention existed to follow.

**Other**
- `apps/web/src/lib/format.ts` (+ `format.test.ts`, 3 tests) — `formatDdMmYyyy` (`date-fns` + `date-fns-tz`'s `toZonedTime`, Asia/Baku, mirrors the API's `formatDdMmYyyyBaku`) and `formatAzn` (`"XX.XX AZN"`). Added `date-fns`/`date-fns-tz` to `apps/web/package.json` (same versions apps/api already uses) since the web app had zero prior date-formatting utility — Global Constraints mandate date-fns/date-fns-tz over native `Intl`/moment/dayjs/luxon.

## Files modified

- `apps/web/src/app/[locale]/dashboard/page.tsx` — added `getSubscriptionSafe()` (best-effort `GET /billing/subscription`, swallows every error incl. 401/403/no-business-yet, returns `null`) called only when `isBusinessOwner`; mounts `<TrialBanner subscription billingHref="/business/billing">` above the cards grid when it succeeds. Also added `businessSection` links to `/business/settings` and `/business/billing`, and an `adminSection` link to `/admin/billing` — these pages were previously unreachable from any nav (settings existed since Task 2.4 but was never linked either).
- `apps/web/src/messages/{az,ru,en}.json` — added `billing` (owner-facing) and `admin.billing` (admin-facing) namespaces, plus 3 new `dashboard.businessSection`/`dashboard.adminSection` CTA keys. Verified full key-set parity across all three locales via a script diff (empty diff both ways).
- `apps/web/package.json`, `pnpm-lock.yaml` — added `date-fns`/`date-fns-tz`.

## API contract consumed (all pre-existing in this worktree, verified by reading the source)

- `GET /billing/subscription`, `GET /billing/invoices`, `GET /billing/invoices/:id/pdf` (`apps/api/src/billing/invoices.controller.ts`) — owner/admin cookie-authed.
- `POST /billing/invoices/:id/pay` (`apps/api/src/payments/payments.controller.ts`) — 200 `{redirectUrl}` | 403 | 409 | 503 `PAYMENT_NOT_AVAILABLE`.
- `POST /billing/change-plan` — **not implemented in this worktree's `apps/api`** (confirmed via grep — no route exists anywhere in `apps/api/src`). Coded to the brief's contract (`{ plan }` body, sets `pendingPlan`) and the dialog gracefully treats a 404 as "coming soon"; will work once a parallel task lands the endpoint.
- `GET /admin/invoices?status=&page=`, `POST /admin/invoices/:id/{mark-paid,void}`, `POST /admin/subscriptions/:id/{extend-trial,discount}`, `POST /admin/businesses` (`apps/api/src/admin/admin-billing.controller.ts`) — all present, all `SessionGuard`+`RolesGuard(@Roles('ADMIN'))`+`DenyImpersonatedGuard`.

## Test summary

- `pnpm --filter @rezerval/web test` → **15 suites / 39 tests passing** (13 new: 5 trial-banner + 2 invoice-table + 2 change-plan-dialog + 3 format.ts + 1 pre-existing count adjustment; 26 pre-existing unaffected).
- `npx tsc --noEmit` → clean.
- `npx eslint .` (whole `apps/web`, not just new files) → clean, zero warnings/errors (including the stricter `react-hooks/set-state-in-effect` and `react-hooks/immutability` rules — both required a real fix, not a suppression: the change-plan dialog's reset-on-reopen moved from a `useEffect` to conditional mounting, and the Pay redirect moved from `window.location.href = url` to `window.location.assign(url)`).
- `pnpm build` (Next.js, Turbopack) → succeeds; `/business/billing` and `/admin/billing` both appear as dynamic (`ƒ`) routes.
- Note: `@rezerval/shared` needed `pnpm --filter @rezerval/shared build` before `apps/web` tests would resolve the workspace import — pre-existing worktree state, not something this task's changes caused (confirmed by the same failure occurring against the pre-existing auth/business-wizard component tests too, before any of my new files existed).

## Self-review notes

- **i18n parity**: verified via a script that diffs the full flattened key-set across `az.json`/`ru.json`/`en.json` — empty diff (both directions) after every message addition.
- **Mobile-first**: all new grids are `grid-cols-1 sm:grid-cols-2`; both invoice tables use the existing `Table` component's built-in `overflow-x-auto` wrapper; the admin `TabsList` uses the same `-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0` horizontal-scroll pattern as `business-settings-tabs.tsx`.
- **Loading/disabled states**: every mutating action (pay, change-plan submit, admin mark-paid/void confirm, extend-trial/discount submit, create-business submit, admin invoice pagination) disables its trigger button while in flight, matching the existing `services-tab.tsx`/`profile-tab.tsx` convention (no spinners anywhere in the existing codebase either, so none added here for consistency).
- **No hardcoded strings**: grepped the new files for `RezervAl`/`rezerval.az` (none) and for stray literal English JSX text (none). Plan codes (`STANDARD`/`PREMIUM`) are rendered directly from data in a couple of spots (plan card, invoice table plan column) — this matches the *existing* convention already in `messages/*.json` where `planStandardName`/`planPremiumName` are identically `"STANDARD"`/`"PREMIUM"` in all three locales (plan-tier names are treated as brand-style identifiers, not translated prose, same as the business-registration wizard already does).
- **Money/dates**: `formatAzn`/`formatDdMmYyyy` used everywhere money/dates are displayed; both unit-tested directly, including a UTC-day-rollover case for the Asia/Baku conversion.

## Concerns for later tasks

- `POST /billing/change-plan` doesn't exist yet in `apps/api` — the dialog is coded to the contract and handles 404 gracefully, but end-to-end verification of the real flow needs to happen once that endpoint lands (parallel task, per the brief).
- `apps/web/src/components/admin/types.ts` duplicates the API's `AdminInvoiceListItem` shape by hand (can't touch `packages/shared` per task boundaries) — if that admin projection's shape ever changes, this file needs a manual update; there's no compile-time link between them.
- No admin nav/header entry point exists yet beyond the dashboard card link added here — fine for now since this is the first admin web page, but worth revisiting once more admin pages exist (a proper `/admin` shell/nav).
- The dashboard's `getSubscriptionSafe()` adds one extra server-side API round-trip to every business-owner's dashboard load; acceptable for now (mirrors the existing `getSessionUser()` round-trip already there) but worth folding into a combined endpoint if the dashboard grows more such best-effort widgets.
