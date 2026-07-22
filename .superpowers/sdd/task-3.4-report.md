# Task 3.4: Public directory + booking flow (web) — Report

## Status: DONE

Worktree branch: `worktree-agent-a945fd3a8853109a6`

## Summary

Implemented the public business directory (replacing the old landing page) and the full customer booking flow: business profile page, a multi-step booking wizard (service → staff → date/slot → confirm → success), an inline sign-in modal, and a reusable `SlotGrid` component.

## What I read first

- `.superpowers/sdd/task-3.4-brief.md` (only present in the main checkout, not this worktree — read from `/Users/s.ahmadpur/Development/booking/.superpowers/sdd/task-3.4-brief.md`).
- `apps/web/src/lib/api.ts`, `session.ts`, `format.ts`, `use-session-user.ts`.
- Auth components: `login-form.tsx`, `login-password-tab.tsx`, `login-otp-tab.tsx`, `login-admin-otp-step.tsx`, `google-login-button.tsx`.
- `packages/shared/src/api-types.ts` / `validation.ts` for the frozen cross-app types (`BusinessCategory`, `finSchema`, `bookingCreateSchema`, etc.).
- **The actual `apps/api` implementation** (`businesses.controller.ts`, `businesses.service.ts`, `bookings.controller.ts`, `bookings.service.ts`, `bookings.schemas.ts`, and the directory e2e spec) — the brief's API contract summary was close but not exact, so I verified the real response shapes against the live API code (I did not modify anything under `apps/api`):
  - `GET /public/businesses` returns a **plain array** of `BusinessPublicDto`, not `{ items, total, page }`. Directory list items carry raw `descriptionAz/Ru/En` (no localization — the endpoint has no `locale` param), and **only ever ACTIVE businesses** (no `acceptingBookings` field on list items; a "temporarily unavailable" badge in the directory is therefore currently unreachable — see Concerns).
  - `GET /public/businesses/:slug?locale=` returns `BusinessProfileDto` with an already-localized `description` string, `services[].name` (already localized), `staff[]`, and `acceptingBookings: boolean`.
  - `GET /public/businesses/:slug/slots?serviceId=&date=&staffId=` returns either `AvailabilitySlotDto[]` or `{ acceptingBookings: false, slots: [] }`.
  - `POST /bookings` (session-cookie auth) → 201 `BookingResponseDto` | 401 | 409 `NOT_ACCEPTING` | 409 `SLOT_TAKEN` with `details.alternatives` | 400 `FIN_REQUIRED`.
  - Google OAuth (`GET /auth/google/callback`) always redirects to a **fixed** `/az/dashboard` or `/az/auth/complete-profile` — no return-to/state support. See Concerns re: the auth-modal Google path.
  - `/appointments` is the customer-appointments route the success screen links to (confirmed against `.superpowers/sdd/task-3.6-brief.md`, a different task's brief, since the route doesn't exist yet in this worktree).

## Files created

- `apps/web/src/app/[locale]/(public)/page.tsx` — thin server page rendering the directory (replaces the deleted `apps/web/src/app/[locale]/page.tsx` landing page; same URL, `/[locale]`).
- `apps/web/src/app/[locale]/b/[slug]/page.tsx` — business profile (server component): header, category badge, city/street, localized description, "not accepting bookings" banner, services list with duration/price and per-service "Book" links, staff list.
- `apps/web/src/app/[locale]/b/[slug]/book/page.tsx` — server component: fetches the profile, shows the not-accepting banner in place of the wizard when `acceptingBookings` is false, otherwise renders `<BookingWizard>`.
- `apps/web/src/components/directory/directory-page.tsx`, `business-card.tsx` — client-side directory: category chips (8 enum values), city + free-text search (debounced 300 ms), "load more" pagination (the API returns a plain array with no total count, so "more" is inferred from a full page of results).
- `apps/web/src/components/booking/booking-wizard.tsx` — the step machine: service → staff (with "anyone" default) → date strip + slot grid → confirm (summary, FIN field only after `FIN_REQUIRED`, SLOT_TAKEN alternatives inline) → success (summary + link to `/appointments`).
- `apps/web/src/components/booking/slot-grid.tsx` — reusable `SlotGrid` + exported `SlotButton`; self-fetches slots given `slug`/`serviceId`/`date`/`staffId`/`onSelect`, so a future consumer (Task 3.6's reschedule flow, per its brief) can drop it in directly.
- `apps/web/src/components/booking/date-strip.tsx` — next-14-days picker (Asia/Baku calendar dates), `dd.MM` labels.
- `apps/web/src/components/booking/auth-modal.tsx` — inline sign-in `Dialog` reusing `LoginPasswordTab`/`LoginOtpTab`/`LoginAdminOtpStep`/`GoogleLoginButton`; on success calls back into the wizard instead of navigating to `/dashboard`.
- `apps/web/src/lib/public-types.ts` — local response DTOs mirroring the *actual* API shapes (same "local to this task" convention `apps/api` itself uses for types not frozen in `@rezerval/shared`).
- `apps/web/src/lib/booking-selection-storage.ts` — `sessionStorage` persistence for the in-progress selection, keyed per business slug.
- `apps/web/src/lib/locale-fallback.ts` — client-side az→ru→en fallback (needed because the directory list isn't pre-localized by the API).
- `apps/web/src/lib/format.ts` — added `formatTimeHHmm` (Baku `HH:mm`) and `toBakuDateString`, with new tests in `format.test.ts`.
- `apps/web/src/components/booking/booking-wizard.test.tsx` — the three required tests (see below).
- Message additions: replaced the now-unused `landing` namespace with `public.directory` / `public.businessPage` / `public.booking` / `public.authModal` in `az.json`, `ru.json`, `en.json` — verified byte-for-byte key parity across all three locales (script-checked, zero missing/extra keys either direction).

## Deleted

- `apps/web/src/app/[locale]/page.tsx` (the old landing page; content replaced by the directory at the same route).

## Key design decisions

- **Auth gate is reactive, not proactive**: `handleConfirm` just calls `POST /bookings` and opens the `AuthModal` on a 401, rather than checking `/auth/me` up front. Fewer round trips, and matches "if not logged in **at confirm**" literally.
- **`sessionStorage` restore-on-mount**: the wizard's `useState` lazy initializer reads `rezerval:booking:<slug>` and jumps straight to the right step (`deriveInitialStep`) if a valid, service-matching selection exists. Every selection change persists via a `useEffect`. This is what Test (a) exercises.
- **SLOT_TAKEN alternatives**: on 409, `startsAtIso` is cleared (so the summary card hides) and `details.alternatives` renders as tappable `SlotButton`s in the same confirm step; picking one adopts it as the new selection and the customer confirms again (no auto-resubmit, to avoid a surprise double-booking POST).
- **`react-hooks/set-state-in-effect` compliance**: both `SlotGrid` and `DirectoryPage` originally called `setState` synchronously at the top of a `useEffect` to flag "loading" before an async fetch — ESLint's newer hook rule flags this. Fixed by (a) in `SlotGrid`, tagging each fetch result with the prop-derived key it was fetched for and treating "loading" as a *derived* render-time value (no state resets in the effect body at all) — and (b) in `DirectoryPage`, moving the "reset page to 1 / flag loading" calls into the event handlers that trigger a new search (button click, input change) rather than an effect.
- **Google sign-in mid-booking limitation**: the API's OAuth callback always redirects to `/az/dashboard` (or `/az/auth/complete-profile`), with no return-to support — I did not (and per scope, could not) change `apps/api`. The password/OTP tabs resume in place via `onAuthenticated`; Google is a full-page redirect that can't. `sessionStorage` still means a customer who manually navigates back to `/b/[slug]/book` after a Google sign-in resumes their selection, just not automatically. Documented in the `AuthModal` JSDoc.

## Tests (TDD)

New file `apps/web/src/components/booking/booking-wizard.test.tsx`, 3 tests, all written before I confirmed them green (RED→GREEN was fast here since the exact API contracts were already nailed down from reading the real `apps/api` code first):

1. **sessionStorage restore**: pre-seeds `sessionStorage`, mounts a fresh `BookingWizard`, and asserts it jumps straight to the confirm step showing the restored date/time — no interaction, no API calls.
2. **FIN required**: drives the wizard to confirm, asserts no FIN input is present, clicks confirm (mocked `POST /bookings` → 400 `FIN_REQUIRED`), asserts the FIN input now appears, types a FIN, confirms again (mocked 201), asserts success and that the second POST body includes `fin`.
3. **SLOT_TAKEN alternatives**: same setup, mocked `POST /bookings` → 409 `SLOT_TAKEN` with one alternative; asserts the alternative renders as a clickable `11:00` button, and clicking it clears the alternatives list and adopts the new time.

## Test/build summary

- `pnpm --filter @rezerval/web test`: **16 files / 45 tests passed** (39 pre-existing + 3 new `format.test.ts` cases for `formatTimeHHmm`/`toBakuDateString` + 3 new `booking-wizard.test.tsx` cases).
- `tsc --noEmit`: clean.
- `eslint`: clean (including the `react-hooks/set-state-in-effect` fixes above).
- `next build`: succeeds; `/[locale]`, `/[locale]/b/[slug]`, `/[locale]/b/[slug]/book` all registered as expected (dynamic for the two `[slug]` routes, static for the directory).
- i18n key parity: scripted diff of flattened keys across `az.json`/`ru.json`/`en.json` — zero missing, zero extra, in either direction.

## Self-review notes / concerns

1. **Directory "temporarily unavailable" badge is currently unreachable.** `businessesService.listPublic` filters to `status: 'ACTIVE'` only (confirmed via `businesses-directory.e2e-spec.ts`), so every directory list item is always accepting bookings — the badge only makes sense (and is implemented) on the business profile page and inside the booking wizard, where `acceptingBookings: false` is real and shown as an info banner in place of the service list / wizard. I did not add a dead badge to the directory card since it can never render; flagging this in case a future API change starts including non-ACTIVE businesses in the list.
2. **Hydration**: `BookingWizard`'s initial `sessionStorage` read happens in a `useState` lazy initializer, guarded for SSR (`typeof window === "undefined"` → `null`). A customer resuming a booking (sessionStorage populated) will see a one-frame hydration correction from the server-rendered "service" step to the client-restored step — React recovers from this automatically, but it's a known, accepted tradeoff rather than an oversight (avoided adding an `isMounted` gate, which would add a visible flash of its own).
3. **Mobile-first**: all new pages use `max-w-md`/`max-w-2xl` centered single-column layouts by default, expanding via `sm:`/`lg:` breakpoints only for the directory grid; `SlotGrid`/date-strip use small tap-friendly buttons (`h-9`/`h-10`) in a 3–4 column grid or horizontally-scrollable strip.
4. Did not touch `apps/api`, `packages/shared`, `business/calendar/`, or `(customer)/` — verified via `git status --porcelain` before committing (only files under `apps/web` I own).

## Commits

1. `feat(web): public directory and booking flow`
