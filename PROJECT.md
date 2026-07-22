# RezervAl — Project Record

Multi-tenant appointment booking platform for appointment-based businesses in
Azerbaijan (barbers, doctors, psychologists, dentists, tutors, coaches, beauty).
Each business gets a public booking page; customers book slots; the platform
bills businesses monthly. Languages: Azerbaijani (source), Russian, English.
Currency AZN, timezone Asia/Baku, dates `dd.MM.yyyy`.

**Status: v1 feature-complete.** All spec requirements implemented, tested, and
independently code-reviewed. Merged to `main`. Not yet launched — see
[What's Left](#whats-left-before-launch).

| Doc | Purpose |
|---|---|
| `README.md` | Local development quickstart |
| `DEPLOYMENT.md` | Docker Compose deployment guide |
| `docs/superpowers/specs/2026-07-21-rezerval-platform-design.md` | The design spec (authority for all behavior) |
| `docs/superpowers/plans/2026-07-21-rezerval-platform.md` | The 26-task implementation plan |

---

## Architecture

pnpm + Turborepo monorepo, TypeScript strict everywhere:

- **`apps/api`** — NestJS 10 + Prisma 6.19.3 (pinned) + PostgreSQL 16 + Redis 7.
  Owns all business logic, auth, and background jobs (BullMQ workers run
  in-process — no separate worker service). PDF rendering via Playwright
  chromium (shared `HtmlToPdfService`). Base path `/api/v1`.
- **`apps/web`** — Next.js (App Router) + Tailwind + shadcn/ui + next-intl.
  Locale-prefixed routes (`/az`, `/ru`, `/en`). Talks to the API over REST,
  forwarding the httpOnly session cookie. Never touches the database.
- **`packages/shared`** — Zod validation schemas (phone +994, VÖEN, FIN…),
  DTO types, branding constants. Single source of "valid" for both apps.

Auth: API-owned opaque sessions (32-byte token, stored SHA-256-hashed,
httpOnly SameSite=Lax cookie; 30d rememberMe / 24h). Passwords argon2id,
OTPs SHA-256-hashed, FIN encrypted at rest (AES-256-GCM).

## What Was Built

### Stage 1 — Foundation & Auth
- Monorepo scaffold, docker infra, Prisma schema with a **DB-level exclusion
  constraint** (`booking_no_overlap`) making double-booking impossible under
  concurrency.
- Email registration with 6-digit OTP (10-min expiry, 5 attempts, 3 req/15min
  per email AND per IP), password + passwordless-OTP login, password reset.
- Google OAuth (account creation/linking by verified email, atomic single-use
  state tokens, profile-completion flow).
- Admin accounts: created only by admins, **mandatory OTP 2FA on every login**,
  user management, impersonation with audit trail and admin-route lockout for
  impersonated sessions.
- Web shell: locale routing, i18n messages, all auth pages, role-aware dashboard.

### Stage 2 — Business Onboarding
- Business registration wizard (5 steps: legal data incl. VÖEN, services in 3
  languages, weekly working hours with breaks, optional staff, policies + plan
  choice). One business per owner (DB-enforced).
- Services/staff/working-hours management APIs with soft-delete when bookings
  exist, last-active-service guard, atomic full-replace hours semantics.
- Settings UI: Profile / Services / Staff / Hours / Policies tabs.
- Public directory with category/city/text search.

### Stage 3 — Booking Core
- Pure slot engine (15-min grid, breaks, buffers, staff-override schedules,
  any-staff least-loaded assignment, timezone-exact, property-tested).
- Race-safe booking creation: in-transaction revalidation + DB constraint as
  final guard; losers get 3 nearest alternative slots. All status transitions
  are compare-and-swap (no lost updates under concurrent cancel/complete).
- Cancel/reschedule with per-business policy windows (owner exempt), atomic
  reschedule keeping price snapshots, walk-in bookings (name+phone only).
- Localized email notifications (confirmation, owner request, cancellations
  both directions) + 24h reminder jobs that self-cancel when bookings die.
- Public booking flow UI (service → staff → date → slot → inline auth →
  confirm, FIN step when required), business calendar (day/week grid, drag to
  reschedule, walk-in dialog), customer appointments + profile pages.

### Stage 4 — Billing
- Trial = 3 calendar months; billing on the registration anniversary day with
  correct short-month clamping (Jan 31 → Feb 28/29). Idempotent daily
  invoicing job (05:00 Baku) — reruns can never double-invoice.
- 0-AZN trial invoices with localized notes ("Pulsuz sınaq müddəti…"),
  sequential numbers `INV-YYYY-NNNNNN` (yearly reset), branded PDF invoices
  emailed + downloadable. All money math in Decimal — no floats anywhere.
- Payment provider interface with a clearly documented **placeholder** for an
  Azerbaijani bank card API (`createPaymentSession/verifyCallback/refund`);
  webhook hardened (atomic status-guarded transitions — a voided invoice can
  never be resurrected to PAID; replay-safe). Until real credentials arrive,
  admins mark invoices paid manually.
- Dunning: warnings day 1 & 4 → day 7 lockout (invoice OVERDUE, subscription
  LOCKED, business read-only — visible but not bookable) → **instant**
  reactivation on payment. Transitions never gated on email delivery.
- Plan changes apply next cycle. Admin powers: create businesses in any tier,
  test accounts, mark-paid/void, extend trial, discounts — all audit-logged.
- Billing UI for owners (plan card, trial/grace/locked banners, invoice table,
  PDF download) and admins.

### Stage 5 — Reporting, Admin, Polish
- Premium-gated (incl. trial-with-Premium) Excel export (appointments +
  summary sheets) and branded PDF report (KPIs, inline-SVG charts, appointment
  table), generated as background jobs with authenticated downloads.
- Admin dashboard: businesses by status/plan, MRR, invoice breakdown, churn
  (documented approximation), audit log viewer — test accounts excluded from
  all metrics.
- Full i18n audit with **permanent key-parity guard tests** (az/ru/en, 641
  keys each); README; test-support module (unreachable in production) powering
  the E2E suite.
- Playwright E2E: register→book→cancel, owner flow, billing time-travel
  (0-AZN invoice + banner + PDF), locale switching incl. email language.
- **Full-stack Docker**: `docker compose up -d --build` runs db + redis + api
  (chromium included, migrations on boot) + web, with health checks.

## Quality & Verification

- **Tests:** 282 API unit + 213 API e2e (real Postgres/Redis, `--runInBand`) +
  128 web unit + 5 Playwright browser journeys. All green on `main`.
- **Process:** every task was implemented by an isolated agent with TDD and
  passed an independent review gate (money-critical code reviewed on the
  strongest model), plus a final whole-branch review: **zero Critical, zero
  Important findings — approved for merge.**
- Real bugs caught and fixed by the review gates along the way: an
  account-enumeration oracle in registration, an OAuth state-token race, a
  webhook that could resurrect voided invoices, HTML injection into the shared
  PDF renderer, a data-loss path in working-hours replacement, missing CORS,
  and a broken migration that would have failed every fresh deploy.

## What's Left Before Launch

Code is done; these need real-world inputs or product decisions:

1. **SMTP provider** — set `SMTP_*` env vars (Brevo/Mailgun free tier or a
   domain mailbox). Until then mail runs log-only.
2. **Google OAuth credentials** — create OAuth client in Google Cloud Console;
   redirect URI: `<API_ORIGIN>/api/v1/auth/google/callback`.
3. **Bank payment API** — fill in `PlaceholderAzBankProvider` (file documents
   exactly what to plug in: endpoints, signature verification, credentials).
   Manual mark-paid works meanwhile.
4. **Domain + HTTPS** — point DNS at the server, put a TLS terminator (e.g.
   Caddy) in front of web:3000/api:3001, set `WEB_ORIGIN`/`API_ORIGIN`,
   rebuild web with the public `NEXT_PUBLIC_API_ORIGIN`.
5. **Secrets** — production `FIN_ENCRYPTION_KEY` (32-byte hex), strong DB
   password, real `VAT_PERCENT` when applicable (default 0).
6. **Backups** — cron the pg_dump one-liner from `DEPLOYMENT.md` + weekly
   off-server copy.
7. **Product sign-offs** (currently documented judgment calls):
   - Completion-rate denominator includes cancellations — keep or exclude?
   - MRR includes GRACE (unpaid ≤7 days) subscriptions — keep or exclude?
8. **Pilot** — seed real businesses, invite the 2–3 friendly barbers/tutors.

## Known Debt (accepted, non-blocking)

- Churn metric approximates via `updatedAt` (can double-count a business that
  both locked and was disabled in one month) — fix by adding a status-history
  table later.
- Expired sessions rejected logically but never purged from the DB — add a
  cleanup cron before large scale.
- Excel report headers are English-only (spec required localization for the
  PDF only).
- No return-to-booking after mid-booking Google login (customer resumes
  manually); no dedicated admin nav shell (pages linked from dashboard).
- API docker image is large (~2.7 GB: chromium + full node_modules for seed
  support) — documented trade-off, slimmable later.
- SMS reminders deliberately deferred (spec decision): phone numbers are
  collected and the notification layer has a channel slot ready.

## Operations Cheat Sheet

```bash
# Full stack
docker compose up -d --build          # start/rebuild everything
docker compose exec api npx prisma db seed   # demo data (optional)
docker compose ps                     # health
docker compose logs -f api            # live logs

# Local development
docker compose up -d db redis && pnpm install && pnpm dev

# Tests
pnpm test                                            # unit (api serialized + web)
cd apps/api && npx jest --config ./test/jest-e2e.json --runInBand   # API e2e
cd apps/web && npx playwright test                   # browser E2E
```

Seeded dev credentials: `admin@rezerval.az` / `admin1234!` (change immediately
on any real deployment).
