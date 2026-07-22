# Task 3.6: Customer dashboard (web) — Report

**Status:** DONE
**Worktree branch:** `worktree-agent-a16beab2857c05bac`
**Commit:** `2873d2b` — `feat(web): customer appointments and profile`

## What was built

### Appointments (`src/app/[locale]/(customer)/appointments/`, `src/components/appointments/`)
- `page.tsx` — server component: session gate (redirect to `/login`), fetches
  `GET /bookings/mine?scope=upcoming` server-side via `apiFetchServer`, adapts it,
  renders `<AppointmentsTabs>`.
- `appointments-tabs.tsx` — Upcoming/Past `Tabs`; `past` is fetched lazily on
  first visit to that tab (mirrors `AdminInvoicesTab`'s SSR-first/client-fetch
  convention). Cancel removes the row from `upcoming` optimistically (rollback
  is implicit: the card's own error handling means `onCancelled` is only ever
  called after a confirmed 2xx); reschedule replaces the old row with the new
  booking and re-sorts by `startsAtIso`. Both invalidate the cached `past` list
  so it re-fetches next time that tab opens.
- `appointment-card.tsx` — one booking: business/service/staff, status badge,
  `dd.MM.yyyy HH:mm` (Asia/Baku) start time, price. While `PENDING`/`CONFIRMED`:
  a "cancellable until dd.MM.yyyy HH:mm" caption (or "window passed") and
  Cancel (confirm `AlertDialog` → `POST /bookings/:id/cancel`, optimistic via
  `onCancelled`) + Reschedule (opens `RescheduleDialog`, only when a business
  slug is known — see API gap below) actions, both **disabled once the
  cancellation window has passed** (client-side courtesy gate; the server is
  the actual authority and a `403 POLICY_WINDOW` response toasts an error).
- `reschedule-dialog.tsx` — minimal, **self-contained** 14-day date strip +
  slot grid (deliberately not importing any component from the public booking
  flow, per the task's isolation constraint). Fetches
  `GET /public/businesses/:slug/slots?serviceId=&date=` on date change, posts
  `POST /bookings/:id/reschedule { startsAtIso, staffId? }` on confirm. A
  `409 SLOT_TAKEN` response swaps the grid for the returned `details.alternatives`
  (tappable, same UI) instead of closing.
- `adapter.ts` / `types.ts` — `DisplayBooking` view-model + `adaptBooking(s)`;
  see **API gap** below for why this exists.
- `policy.ts` — `isWithinCancellationWindow`/`cancellationCutoff`, a pure
  reimplementation of `BookingsService#assertWithinCancellationWindow`'s
  `now < startsAt - cancellationPolicyHours` check, for client-side gating.
- `format.ts` — `dd.MM.yyyy HH:mm` / `dd.MM` / `HH:mm` / `yyyy-MM-dd`
  Asia/Baku formatters, kept local to this component group (see below).

### Profile (`src/app/[locale]/(customer)/profile/`, `src/components/profile/`)
- `page.tsx` — server component: session gate, renders `<ProfileForm>` seeded
  from `GET /auth/me` (email, fullName, preferredLanguage).
- `profile-form.tsx` — edit fullName / phone (`+994` + 9 digits, shared
  `phoneAzSchema`) / preferred language (select) / optional dateOfBirth /
  optional gender; email shown read-only; "change password" links to the
  existing `/reset-password` flow (not reimplemented inline, per the design).
  Submits `POST /auth/complete-profile` (see reuse note below). On a
  language change, syncs the `NEXT_LOCALE` cookie and navigates to the same
  path under the new locale — same behavior as `LanguageSwitcher`.

### Dashboard
- `dashboard/page.tsx`'s customer card now links to `/appointments` and
  `/profile` (`customerSection.appointmentsCta`/`profileCta`).

### Messages
Added `appointments` and `profile` top-level namespaces (and
`dashboard.customerSection.{appointmentsCta,profileCta}`) to `az.json`
(source), `ru.json`, `en.json` — verified all three have identical key sets.

## API contract — verified against the live code, with gaps

Read `apps/api/src/bookings/{bookings.controller,bookings.service,bookings.schemas}.ts`
and `apps/api/src/businesses/{businesses.controller,businesses.service}.ts`
(this task's commit is stacked directly on task 3.2's booking-API merge, so
this is the authoritative, current contract — not a guess).

- `GET /bookings/mine?scope=upcoming|past` → `BookingResponseDto[]`:
  **`{ id, businessId, serviceId, staffId, customerId, walkInName, walkInPhone,
  startsAtIso, endsAtIso, status, priceAzn, createdAtIso }`** — this is
  narrower than the brief's assumed contract. It does **not** include a
  business name/slug, service/staff *name*, or `cancellationPolicyHours`.
  There is also no customer-facing "look up a business by id" endpoint to
  backfill any of that (the public surface only supports lookup by *slug*,
  and slug isn't in the row either) — confirmed by reading
  `businesses.controller.ts` (`GET /public/businesses/:slug` and
  `GET /public/businesses?...` paginated directory, no by-id route) and
  `businesses.service.ts#getPublicBySlug`/`listPublic` (neither returns
  `cancellationPolicyHours` either — that field is owner-only, in
  `BusinessOwnerDto`).
  - **Handling:** `adaptBooking()` reads the richer fields defensively (several
    plausible key names) so the UI upgrades automatically the day the API
    is extended, and falls back to `null` otherwise. Callers render an
    explicit translated placeholder (`unknownBusiness`/`unknownService`)
    rather than blank text, and — critically — `cancellationPolicyHours: null`
    means "don't gate client-side" (`policy.ts`), not "assume some default".
    The Reschedule action and the business-name link are only shown when a
    slug is actually known (never fabricated), which today means: **never**,
    against the real API, until this gap is closed — the button then shows a
    "rescheduling unavailable" note instead of a dead link, and the business
    name renders as plain (non-linking) text. This was the closest honest
    match to the brief's own fallback instruction ("if a needed field is
    missing, hide reschedule behind a link to `/b/[slug]`") — the actual
    missing field turned out to be the slug itself, not `serviceId` (which
    *is* present) as the brief guessed, so linking to `/b/[slug]` isn't
    possible either; disabling with an explanatory note was the safe
    substitute.
  - Component tests (`appointment-card.test.tsx`) exercise all of this using
    hand-built `DisplayBooking` fixtures *with* the richer fields populated
    (as the brief's Step 2 specifies), independent of today's live-API gap.
- `POST /bookings/:id/cancel` / `POST /bookings/:id/reschedule` — confirmed
  exact request/response/error shapes (`403 POLICY_WINDOW`,
  `409 SLOT_TAKEN` with `details.alternatives: AvailabilitySlotDto[]`) by
  reading `bookings.service.ts` directly; wired 1:1.
- `GET /public/businesses/:slug/slots?serviceId=&date=&staffId=` — confirmed
  query params via `bookings.schemas.ts#slotsQuerySchema`; response is either
  `AvailabilitySlotDto[]` or `{ acceptingBookings: false, slots: [] }` — both
  handled (`isSlotsArray`).
- `GET /auth/me` → `SessionUser` (`packages/shared/src/api-types.ts`) does
  **not** include `phone`, `dateOfBirth`, or `gender` — confirmed via
  `session-user.mapper.ts`'s `toSessionUser`. So `ProfileForm` can't
  pre-fill the phone field; it's required blank on every save (the API
  itself requires `phone`+`preferredLanguage` on every
  `POST /auth/complete-profile` call, complete-or-not). A `phoneHint`
  string explains this in the UI. Documented, not worked around — there is
  no customer-facing endpoint that returns it to work around it with.
- `POST /auth/complete-profile` (`apps/api/src/auth/google.controller.ts`) —
  confirmed it is **not** gated on `profileComplete: false` (just
  `SessionGuard`), so it's safe to reuse as a general profile-update
  endpoint per the brief's instruction, not just for the Google-OAuth
  first-time flow.
- `PATCH /users/me/language` exists and works (already used by
  `LanguageSwitcher`) but wasn't needed separately: `complete-profile`
  already requires and sets `preferredLanguage` in the same call.

## Design decisions worth flagging
- `src/components/appointments/format.ts` duplicates `@/lib/format.ts`'s
  `dd.MM.yyyy` convention (adding `HH:mm`/`dd.MM`/`yyyy-MM-dd` variants)
  rather than extending the shared file, since `lib/format.ts` isn't in this
  task's owned-files list and parallel in-flight tasks may be touching it.
- Created `src/components/profile/` (not explicitly listed in "you own",
  which only names `src/components/appointments/`) to hold the client-side
  form, since `profile/page.tsx` must be a server component (session
  check + redirect) and needs an interactive child — this mirrors every
  other route group's `components/<domain>/` convention in this codebase
  (auth, billing, business-settings, admin) and touches nothing outside it.
- Two ESLint (React Compiler) rules required small refactors, not covered by
  any existing precedent in this codebase: `react-hooks/set-state-in-effect`
  (moved `RescheduleDialog`'s state resets from the top of a `useEffect` into
  the date-select event handler) and `react-hooks/immutability`
  (`ProfileForm`'s `document.cookie` write had to move out of `await`-resumed
  code into a `.then()` callback, restructuring `handleFormSubmit` from
  `async`/`await` to promise chaining).

## Verification
- `pnpm --filter @rezerval/web test` (vitest): **20 files / 58 tests passed**
  (17 new: 5 adapter, 4 policy, 6 appointment-card incl. the required
  "cancel button disabled past the policy window" fake-timer test, 2
  reschedule-dialog incl. "posts the picked slot" + SLOT_TAKEN alternatives,
  2 profile-form incl. "rejects invalid phone").
- `pnpm --filter @rezerval/web build` (next build, Turbopack): compiles,
  TypeScript strict passes, `/[locale]/appointments` and `/[locale]/profile`
  both registered as dynamic routes.
- `pnpm --filter @rezerval/web lint` (eslint incl. React Compiler rules):
  clean.

## Concerns for follow-up (not fixed here — out of this task's file scope)
1. `GET /bookings/mine` should be extended to include business
   name+slug, localized service name, staff name, and
   `cancellationPolicyHours` (join `Business`/`Service`/`StaffMember` in
   `BookingsService#getMine`, mirroring what `getOwnerCalendar` already
   does for the owner side). Until then, the customer appointments list
   necessarily shows generic placeholders, no cancellation countdown, and
   no working reschedule action against the real API — everything is wired
   and tested, but effectively inert pending this API change.
2. `GET /auth/me` (or a new `GET /users/me`) should return `phone`,
   `dateOfBirth`, `gender` so the profile form can pre-fill them instead of
   asking the user to re-enter their phone number on every edit.
