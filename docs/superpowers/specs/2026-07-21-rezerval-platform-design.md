# RezervAl — Platform Design Spec

**Date:** 2026-07-21
**Source:** `doc/appointment-platform-spec-and-deployment.pdf`, Part 1 only (requirements). Parts 2–4 (Django stack, deployment guide, build order) are explicitly discarded.
**Scope note:** Production deployment/backups scripting is out of scope for this spec.

## 1. Concept

Multi-tenant appointment booking platform for appointment-based businesses in Azerbaijan (barbers, doctors, psychologists, dentists, tutors, coaches, beauty, other). Each business gets a public booking page; customers book slots; the platform bills businesses monthly. Languages: Azerbaijani (source/default), Russian, English. Timezone fixed Asia/Baku; currency AZN; dates `dd.MM.yyyy`.

## 2. Confirmed product decisions

| Decision | Choice |
|---|---|
| Platform name | RezervAl (placeholder domain `rezerval.az`; branding centralized for easy rename) |
| Premium during trial | Yes — businesses that pick Premium at signup get Premium features during trial |
| VAT | Invoice has VAT line, configurable %, default 0% for MVP |
| SMS reminders | Later. Email-only for MVP; phone collected now, notification layer designed with a channel slot |
| Plan changes | Take effect next billing cycle (no proration) |

## 3. Architecture

**Monorepo** (pnpm workspaces + Turborepo):

- `apps/web` — Next.js (App Router), Tailwind CSS + shadcn/ui, next-intl. Renders everything user-facing: public directory, business booking pages (`/b/[slug]`), customer dashboard, business dashboard, admin panel. Talks to the API over REST (server components + client mutations), forwarding the session cookie. Never touches the database.
- `apps/api` — NestJS + Prisma + PostgreSQL. Owns all business logic, the database, auth, and background jobs. Modules: `auth`, `users`, `businesses`, `services`, `staff`, `scheduling`, `bookings`, `billing`, `payments`, `notifications`, `reports`, `admin`, `audit`.
- `packages/shared` — TypeScript types and Zod validation schemas (e.g. VÖEN format, +994 phone) used by both apps.

**Background jobs:** Redis + BullMQ. Daily invoice-generation cron, 24h booking reminders (delayed jobs), grace-period expiry, OTP email sends. All jobs idempotent.

**Key libraries:** PDFs (invoices, reports) via HTML templates rendered with Playwright/Chromium server-side. Excel via ExcelJS. Email via Nodemailer over SMTP (provider-agnostic, localized templates). Passwords via argon2.

**Local dev:** Docker Compose for Postgres + Redis; both apps run with hot reload on the host.

## 4. User roles

- **Admin** — platform staff. Full access: create/edit any user in any tier, manage subscriptions manually, view all invoices, impersonate users, disable accounts.
- **Business Owner** — owns one business profile: services, working hours, staff, calendar, own customers, subscription, exports (Premium).
- **Customer** — books with any business, sees own upcoming/past appointments, cancels/reschedules within business rules.

One email = one account. Roles are a set on the user: a Customer who registers a business gains `BUSINESS_OWNER` on the same account.

## 5. Data model (Prisma / PostgreSQL)

### Identity & tenancy
- **User** — email (unique), passwordHash (nullable for Google-only), fullName, phone (+994, validated), dateOfBirth?, gender?, fin? (encrypted at rest), preferredLanguage (az/ru/en), roles set (`CUSTOMER` | `BUSINESS_OWNER` | `ADMIN`), googleId?, profileComplete, isDisabled, timestamps.
- **OtpCode** — email/userId, hashed 6-digit code, purpose (`REGISTER` | `LOGIN` | `RESET` | `ADMIN_2FA`), expiresAt (10 min), attemptCount (max 5), consumedAt.
- **Session** — token hash, userId, expiresAt (30d "remember me", else 24h), impersonatedByAdminId?.

### Business domain
- **Business** — ownerId, slug, publicName, legalName, VÖEN (10 digits, validated), legalForm (Fiziki şəxs / MMC / other), category, contact person, phone, email, address (city + street, optional lat/lng), logo?, description_az/ru/en (az mandatory), requireCustomerFin flag (default off), autoConfirmBookings flag, cancellationPolicyHours, status (`ACTIVE` | `READ_ONLY` | `DISABLED`), isTestAccount.
- **Service** — businessId, name_az/name_ru/name_en (az mandatory), durationMin, priceAzn, bufferMin, isActive.
- **StaffMember** — businessId, name, isActive. **StaffService** join: which services each staff member performs.
- **WorkingHours** — per-weekday intervals with breaks, attached to the business, optionally overridden per staff member.

### Booking domain
- **Booking** — businessId, serviceId, staffId?, customerId? (nullable), walkInName?/walkInPhone?, startsAt/endsAt (UTC storage, Asia/Baku logic), status (`PENDING` → `CONFIRMED` → `COMPLETED` / `CANCELLED_BY_CUSTOMER` / `CANCELLED_BY_BUSINESS` / `NO_SHOW`), priceAzn snapshot, finProvidedAt?. DB-level overlap constraint on (staff-or-business, time range) prevents double booking under concurrency. Walk-ins are customer-less bookings (name + phone only), not ghost accounts.

### Billing domain
- **Subscription** — businessId, plan (`STANDARD` 30 AZN | `PREMIUM` 50 AZN), pendingPlan?, trialEndsAt (registration + 3 calendar months), billingAnchorDay (registration day-of-month; short months bill on their last day), status (`TRIAL` | `ACTIVE` | `GRACE` | `LOCKED`), discountPercent?, currentPeriodEnd.
- **Invoice** — number `INV-YYYY-NNNNNN` from a DB sequence (resets yearly), businessId, periodStart/End, plan, amountAzn (0.00 for trial months), vatPercent, status (`PAID` | `FREE_PERIOD` | `UNPAID` | `OVERDUE` | `VOID`), pdfPath, issuedAt, paidAt?, markedPaidByAdminId?. Unique on (subscriptionId, periodStart) for idempotency.
- **Payment** — invoiceId, provider (`PLACEHOLDER_AZBANK` | `MANUAL`), external ref, status, raw callback payload.

### Cross-cutting
- **AuditLog** — actorId, action, targetType/targetId, metadata JSON, ip, createdAt. Covers admin actions, logins, payment events, impersonation.
- **Notification** — recipient, type, language, channel (`EMAIL`; SMS slot later), status, relatedBookingId/invoiceId. Acts as a send log to prevent duplicate reminders.

**i18n for user content:** three columns per translatable field (only 3 fixed locales), fallback az → ru → en.

## 6. Authentication

All auth lives in the API; sessions are opaque random tokens stored hashed, delivered as secure httpOnly `SameSite=Lax` cookies. Next.js middleware forwards the cookie; the API alone validates.

- **Email registration:** email → hashed OTP emailed (10 min, 5 attempts) → verify → set password → complete profile. Account is created only after OTP verification.
- **Google OAuth:** API owns the flow (`/auth/google` + callback). Match by googleId or verified email → link or auto-create with `profileComplete: false`; frontend forces profile completion (phone etc.) before proceeding. Password and Google can coexist.
- **Login:** email+password, Google, or passwordless email OTP. Password reset via OTP (purpose `RESET`).
- **Admin:** created by another admin only; email+password + mandatory email OTP (2FA) on every login, no device remembering.
- **Rate limits (Redis):** max 3 OTP requests per 15 min per email and per IP; attempt caps enforced server-side.
- **Impersonation:** admin gets a new session with `impersonatedByAdminId` set; UI banner; all actions audit-log the real admin; impersonated sessions cannot access admin endpoints; "exit" restores the admin session.
- **Business registration:** logged-in user (or new signup) completes a wizard collecting business fields → gains `BUSINESS_OWNER` role → `Business` + `Subscription` created, trial starts immediately.

## 7. Booking engine

**Slot computation** (server-side, all in Asia/Baku):
1. Working hours for the weekday — staff member's individual schedule if one is selected, else business hours — minus breaks.
2. Candidate starts on a 15-minute grid.
3. Candidate survives if `[start, start + duration + buffer]` overlaps no `PENDING`/`CONFIRMED` booking for that staff member (or the business, when staff-less) and is not in the past.
4. "Any staff": union of per-staff availability; on booking, assign the least-loaded available staff member.

**Creation:** pick service → staff (if any) → slot → if not logged in, inline OTP/Google login preserving the selection → confirm (FIN field shown only if business requires it and user has none stored) → API re-validates in a transaction; the DB overlap constraint is the final guarantee. Loser of a race gets alternatives. Status starts `PENDING` (manual-confirm) or `CONFIRMED` (auto-confirm, per business setting).

**Cancel/reschedule:** customer allowed while `now < startsAt − cancellationPolicyHours`; reschedule = atomic cancel + rebook. Business can always cancel/reschedule.

**Business calendar:** day/week grid custom-built on shadcn primitives — drag to reschedule, click booking → confirm/complete/no-show/cancel, click empty slot → manual walk-in booking (name + phone only).

**Public directory:** search by category + city, plus direct links `/b/business-slug`. Businesses in `READ_ONLY`/`DISABLED` status accept no new bookings (public page shows "temporarily unavailable" for slot search).

**Notifications** (email, recipient's language): booking confirmation, 24h reminder (BullMQ delayed job, cancelled if booking dies first), cancellation notices both directions, "new booking request" to owner for manual-confirm businesses.

## 8. Billing engine

**Trial:** `trialEndsAt = registration + 3 calendar months`; `billingAnchorDay = registration day-of-month`. Standard features for all trials; Premium features too if Premium was chosen. Billing starts at the chosen tier after trial.

**Invoicing:** daily BullMQ cron (early morning Asia/Baku) finds subscriptions whose anchor day is today (last day of month for short months) and generates the invoice for the coming period:
- Trial months → amount 0.00, status `FREE_PERIOD`, localized note ("Pulsuz sınaq müddəti — 2-ci ay / 3. Ödənişli dövr … tarixindən başlayır.") and exact first-payment date. Dashboard banner mirrors this ("2 free months left, first payment 30 AZN on 17.10.2026").
- Paid months → plan price minus discountPercent, VAT line (configurable %, default 0), status `UNPAID`.
- Idempotent via the (subscriptionId, periodStart) unique constraint.
- Invoice PDF (platform details, business legal name + VÖEN, period, plan, amount, VAT, status) rendered in the owner's language, emailed automatically, downloadable in dashboard.

**Payments:** `PaymentProvider` interface — `createPaymentSession()`, `verifyCallback()`, `refund()` — with a clearly-marked `PlaceholderAzBankProvider` stub (config blank until the bank API is available). Until then, admin marks invoices paid manually.

**Dunning:** invoice unpaid past due → subscription `GRACE`, warning emails on days 1, 4, 7 → after 7 days invoice `OVERDUE`, subscription `LOCKED`, business `READ_ONLY` (calendar/data visible; no new bookings). Payment or admin mark-paid → instant reactivation.

**Plan changes:** recorded as `pendingPlan`, applied at next invoice generation.

**Admin billing powers** (all audit-logged): create businesses in any tier with/without trial, mark test accounts (excluded from revenue stats), mark invoices paid/void, extend trial, apply discount %.

## 9. Reporting (Premium)

Plan-gated (Premium, or trial with Premium chosen). Owner picks a date range; generation runs as a BullMQ job (UI shows progress → download link); files stored per-business, authenticated download only.

- **Excel (ExcelJS):** "Appointments" sheet — one row per booking (date, time, service, staff, customer name, phone, status, price); "Summary" sheet — totals by service, by staff, by status, revenue (completed bookings only; counted statuses stated on the sheet).
- **PDF (HTML → Playwright):** branded cover (logo + period), KPI blocks (total appointments, completion rate, no-show rate, revenue), charts as inline SVG (appointments per week, top services), appointment table. Localized to the owner's language.

**Admin platform version:** dashboard + exports — business counts by status/plan, MRR, invoice status breakdown, churn (businesses locked/disabled in the month), excluding test accounts.

## 10. i18n

- UI strings in next-intl message files; az is the source language, ru/en translations. Switcher everywhere; choice stored per user.
- Emails, invoices, and PDF reports rendered in the recipient's language from the same message-file format.
- User content: three optional fields per language, az mandatory, fallback az → ru → en.
- Formats fixed: `dd.MM.yyyy`, AZN, Asia/Baku.

## 11. Security & non-functional

- Mobile-first responsive web app (no native apps).
- argon2 password hashing; OTPs stored hashed; FIN encrypted at rest (AES-GCM, key from env).
- Audit log for admin actions, logins, payment events.
- Rate limiting on auth endpoints; CSRF protection via SameSite cookies + origin checks; secrets via env.
- Target scale: a few hundred businesses, a few thousand bookings/day.

## 12. Testing strategy

- **Billing (deepest coverage):** unit tests for trial math, anchor-day edge cases (incl. Jan 31 → Feb 28/29), idempotent invoice generation, dunning transitions, plan-change timing.
- **Slot computation:** property-style unit tests — no overlapping slots, breaks/buffers respected, policy windows enforced, staff-schedule overrides.
- **Booking concurrency:** integration test proving the DB overlap constraint under parallel booking attempts.
- **E2E (Playwright):** register → book → cancel happy paths; business owner confirm/no-show flow.

## 13. Suggested implementation decomposition

Each stage gets its own implementation plan:
1. Foundation: monorepo scaffold, Prisma schema, auth (OTP + Google + sessions + admin 2FA), roles.
2. Business onboarding: registration wizard, services, staff, working hours, business settings.
3. Booking core: slot engine, public directory + booking pages, calendar, notifications.
4. Billing: trial/anchor logic, invoice cron + PDF, payment placeholder, dunning, admin billing tools.
5. Reporting + polish: Excel/PDF exports, admin dashboard, full az/ru/en translation pass.
