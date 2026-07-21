# RezervAl Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Every task implementer MUST read the spec first:** `docs/superpowers/specs/2026-07-21-rezerval-platform-design.md`. This plan defines contracts and task boundaries; the spec defines behavior. On conflict, the spec wins — flag the conflict in your report.

**Goal:** Build RezervAl — a multi-tenant appointment booking platform (az/ru/en) with public booking pages, business dashboards, subscription billing with trial/invoicing/dunning, and Premium reporting.

**Architecture:** pnpm+Turborepo monorepo. `apps/api` (NestJS + Prisma + PostgreSQL + Redis/BullMQ) owns all business logic, auth (httpOnly cookie sessions), and background jobs. `apps/web` (Next.js App Router + Tailwind + shadcn/ui + next-intl) renders all UI and calls the API over REST, forwarding the session cookie. `packages/shared` holds Zod schemas and API types used by both.

**Tech Stack:** TypeScript, Next.js 15 (App Router), NestJS 10, Prisma 5, PostgreSQL 16, Redis 7, BullMQ, next-intl, Tailwind + shadcn/ui, Zod, argon2, Nodemailer, Playwright (PDF render + E2E), ExcelJS, Vitest (unit), Jest (Nest default is fine if scaffolded; otherwise Vitest everywhere).

## Global Constraints

- Node ≥ 20, pnpm ≥ 9. All packages TypeScript `strict: true`.
- Timezone for all business logic: `Asia/Baku` (UTC+4, no DST). Store timestamps UTC in DB. Use `date-fns` + `date-fns-tz` (no moment/dayjs/luxon).
- Currency always AZN, format `30.00 AZN`. Dates displayed `dd.MM.yyyy`.
- Locales: `az` (source/default), `ru`, `en`. User-content fallback order: az → ru → en.
- Platform name "RezervAl", domain placeholder `rezerval.az` — both only via `packages/shared/src/branding.ts` (`BRAND_NAME`, `BRAND_DOMAIN`), never hardcoded elsewhere.
- Phone format: `+994` followed by 9 digits. VÖEN: exactly 10 digits. FIN: exactly 7 alphanumeric uppercase chars.
- OTP: 6 digits, 10 min expiry, max 5 verify attempts, max 3 requests / 15 min per email and per IP.
- Sessions: opaque 32-byte random token, stored SHA-256-hashed; cookie `rezerval_session`, httpOnly, Secure (prod), SameSite=Lax; 30 d with rememberMe else 24 h.
- Plans: STANDARD 30 AZN/mo, PREMIUM 50 AZN/mo. Trial = 3 calendar months. VAT default 0%, configurable via env `VAT_PERCENT`.
- Passwords: argon2id. OTPs stored hashed (SHA-256). FIN encrypted at rest (AES-256-GCM, key from env `FIN_ENCRYPTION_KEY`, 32-byte hex).
- Commit after every task with a conventional-commit message. All tests green before commit.
- Env via `.env` files; `.env.example` kept current in every task that adds a variable.
- API base path `/api/v1`. All error responses: `{ statusCode, error, message, details? }`.

## Execution Dependency Graph (for parallel dispatch)

```
1.1 scaffold
 └─► 1.2 prisma schema ──► 1.4 api core ──► 1.5 otp ──► 1.6 sessions/login ──► 1.7 google
 └─► 1.3 shared pkg   ──┘                                    │                ──► 1.8 admin 2FA/impersonation
                                                             └──► 1.9 web shell + auth pages
Stage 2 (needs 1.6, 1.9):  2.1 businesses ──► 2.2 services/staff/hours ──► {2.3 wizard UI, 2.4 settings UI}
Stage 3 (needs 2.2):       3.1 slot engine ──► 3.2 bookings api ──► {3.3 notifications, 3.4 public booking UI, 3.5 calendar UI, 3.6 customer dashboard}
Stage 4 (needs 2.1; parallel to Stage 3): 4.1 billing core ──► {4.2 invoice pdf, 4.3 payments, 4.4 dunning} ──► 4.5 billing UI
Stage 5 (needs 3.x + 4.x): {5.1 excel, 5.2 pdf report} ──► 5.3 admin dashboard ──► 5.4 i18n pass + E2E
```

Tasks in `{braces}` may run in parallel (separate worktrees, merge in listed order).

---

## Stage 1 — Foundation

### Task 1.1: Monorepo scaffold

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.gitignore`, `.env.example`, `docker-compose.yml`, `tsconfig.base.json`
- Create: `apps/api/` (NestJS via `nest new`, strip to minimum), `apps/web/` (Next.js via `create-next-app` with Tailwind, App Router, src dir), `packages/shared/` (plain tsup-built TS package)

**Interfaces:**
- Produces: workspace names `@rezerval/api`, `@rezerval/web`, `@rezerval/shared`. Scripts at root: `pnpm dev` (turbo run dev), `pnpm test`, `pnpm build`, `pnpm lint`.
- Produces: `docker-compose.yml` with services `db` (postgres:16, port 5432, volume) and `redis` (redis:7, port 6379). `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/rezerval`.

- [ ] **Step 1:** Init root: `pnpm init`, add `pnpm-workspace.yaml` (`packages: ["apps/*", "packages/*"]`), `turbo.json` with `dev` (persistent), `build` (dependsOn `^build`), `test`, `lint` pipelines.
- [ ] **Step 2:** Scaffold `apps/web` with `pnpm create next-app@latest apps/web --ts --tailwind --app --src-dir --eslint --no-import-alias`; add shadcn/ui init (`pnpm dlx shadcn@latest init`).
- [ ] **Step 3:** Scaffold `apps/api` with `pnpm dlx @nestjs/cli new api` into `apps/api`, switch to pnpm, delete sample controller/service tests, set global prefix `api/v1` in `main.ts`, enable `ValidationPipe` and cookie parsing (`cookie-parser`).
- [ ] **Step 4:** Create `packages/shared` with `tsup` build, `src/index.ts` exporting `branding.ts` (`export const BRAND_NAME = "RezervAl"; export const BRAND_DOMAIN = "rezerval.az";`).
- [ ] **Step 5:** Write `docker-compose.yml` (db + redis as above), `.env.example` with `DATABASE_URL`, `REDIS_URL=redis://localhost:6379`, `API_PORT=3001`, `WEB_ORIGIN=http://localhost:3000`, `API_ORIGIN=http://localhost:3001`.
- [ ] **Step 6:** Verify: `docker compose up -d`, `pnpm install`, `pnpm build` succeeds, `pnpm dev` starts web on 3000 and api on 3001 (`GET http://localhost:3001/api/v1/health` → `{"status":"ok"}` — add a `HealthController` returning that).
- [ ] **Step 7:** Commit: `chore: scaffold monorepo (web, api, shared, docker-compose)`

### Task 1.2: Prisma schema, migration, seed

**Files:**
- Create: `apps/api/prisma/schema.prisma`, `apps/api/prisma/seed.ts`
- Modify: `apps/api/package.json` (prisma scripts, `prisma.seed` config)

**Interfaces:**
- Produces: the complete DB contract below. Later tasks import the generated client via `PrismaService`. **Do not deviate from names/enums without updating this plan.**

- [ ] **Step 1:** Write `schema.prisma` exactly (plus standard generator/datasource blocks):

```prisma
enum Locale { az ru en }
enum Role { CUSTOMER BUSINESS_OWNER ADMIN }
enum OtpPurpose { REGISTER LOGIN RESET ADMIN_2FA }
enum LegalForm { FIZIKI_SHEXS MMC OTHER }
enum BusinessCategory { BARBER DOCTOR PSYCHOLOGIST DENTIST TUTOR COACH BEAUTY OTHER }
enum BusinessStatus { ACTIVE READ_ONLY DISABLED }
enum BookingStatus { PENDING CONFIRMED COMPLETED CANCELLED_BY_CUSTOMER CANCELLED_BY_BUSINESS NO_SHOW }
enum Plan { STANDARD PREMIUM }
enum SubscriptionStatus { TRIAL ACTIVE GRACE LOCKED }
enum InvoiceStatus { PAID FREE_PERIOD UNPAID OVERDUE VOID }
enum PaymentProviderKind { PLACEHOLDER_AZBANK MANUAL }
enum PaymentStatus { INITIATED SUCCEEDED FAILED REFUNDED }
enum NotificationChannel { EMAIL }
enum NotificationStatus { QUEUED SENT FAILED }

model User {
  id                String    @id @default(cuid())
  email             String    @unique
  passwordHash      String?
  googleId          String?   @unique
  fullName          String
  phone             String?
  dateOfBirth       DateTime?
  gender            String?
  finEncrypted      String?
  preferredLanguage Locale    @default(az)
  roles             Role[]
  profileComplete   Boolean   @default(false)
  isDisabled        Boolean   @default(false)
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt
  sessions          Session[]
  businesses        Business[]
  bookings          Booking[]
}

model OtpCode {
  id           String     @id @default(cuid())
  email        String
  codeHash     String
  purpose      OtpPurpose
  expiresAt    DateTime
  attemptCount Int        @default(0)
  consumedAt   DateTime?
  createdAt    DateTime   @default(now())
  @@index([email, purpose])
}

model Session {
  id                    String   @id @default(cuid())
  tokenHash             String   @unique
  userId                String
  user                  User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  impersonatedByAdminId String?
  expiresAt             DateTime
  createdAt             DateTime @default(now())
  @@index([userId])
}

model Business {
  id                      String           @id @default(cuid())
  ownerId                 String
  owner                   User             @relation(fields: [ownerId], references: [id])
  slug                    String           @unique
  publicName              String
  legalName               String
  voen                    String
  legalForm               LegalForm
  category                BusinessCategory
  contactFullName         String
  phone                   String
  email                   String
  city                    String
  street                  String
  lat                     Float?
  lng                     Float?
  logoPath                String?
  descriptionAz           String?
  descriptionRu           String?
  descriptionEn           String?
  requireCustomerFin      Boolean          @default(false)
  autoConfirmBookings     Boolean          @default(true)
  cancellationPolicyHours Int              @default(2)
  status                  BusinessStatus   @default(ACTIVE)
  isTestAccount           Boolean          @default(false)
  createdAt               DateTime         @default(now())
  updatedAt               DateTime         @updatedAt
  services                Service[]
  staff                   StaffMember[]
  workingHours            WorkingHours[]
  bookings                Booking[]
  subscription            Subscription?
}

model Service {
  id          String   @id @default(cuid())
  businessId  String
  business    Business @relation(fields: [businessId], references: [id], onDelete: Cascade)
  nameAz      String
  nameRu      String?
  nameEn      String?
  durationMin Int
  priceAzn    Decimal  @db.Decimal(10, 2)
  bufferMin   Int      @default(0)
  isActive    Boolean  @default(true)
  staff       StaffService[]
  bookings    Booking[]
}

model StaffMember {
  id         String   @id @default(cuid())
  businessId String
  business   Business @relation(fields: [businessId], references: [id], onDelete: Cascade)
  name       String
  isActive   Boolean  @default(true)
  services   StaffService[]
  workingHours WorkingHours[]
  bookings   Booking[]
}

model StaffService {
  staffId   String
  serviceId String
  staff     StaffMember @relation(fields: [staffId], references: [id], onDelete: Cascade)
  service   Service     @relation(fields: [serviceId], references: [id], onDelete: Cascade)
  @@id([staffId, serviceId])
}

model WorkingHours {
  id         String       @id @default(cuid())
  businessId String
  business   Business     @relation(fields: [businessId], references: [id], onDelete: Cascade)
  staffId    String?
  staff      StaffMember? @relation(fields: [staffId], references: [id], onDelete: Cascade)
  weekday    Int          // 0=Monday .. 6=Sunday
  startMin   Int          // minutes from midnight Asia/Baku, e.g. 540 = 09:00
  endMin     Int
  breakStartMin Int?
  breakEndMin   Int?
  @@index([businessId, weekday])
}

model Booking {
  id            String        @id @default(cuid())
  businessId    String
  business      Business      @relation(fields: [businessId], references: [id])
  serviceId     String
  service       Service       @relation(fields: [serviceId], references: [id])
  staffId       String?
  staffMember   StaffMember?  @relation(fields: [staffId], references: [id])
  customerId    String?
  customer      User?         @relation(fields: [customerId], references: [id])
  walkInName    String?
  walkInPhone   String?
  startsAt      DateTime
  endsAt        DateTime      // includes buffer
  status        BookingStatus @default(PENDING)
  priceAzn      Decimal       @db.Decimal(10, 2)
  finProvidedAt DateTime?
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt
  @@index([businessId, startsAt])
  @@index([staffId, startsAt])
  @@index([customerId, startsAt])
}

model Subscription {
  id               String             @id @default(cuid())
  businessId       String             @unique
  business         Business           @relation(fields: [businessId], references: [id], onDelete: Cascade)
  plan             Plan
  pendingPlan      Plan?
  trialEndsAt      DateTime
  billingAnchorDay Int                // 1..31
  status           SubscriptionStatus @default(TRIAL)
  discountPercent  Int                @default(0)
  currentPeriodEnd DateTime
  createdAt        DateTime           @default(now())
  invoices         Invoice[]
}

model Invoice {
  id                  String        @id @default(cuid())
  number              String        @unique // INV-2026-000123
  subscriptionId      String
  subscription        Subscription  @relation(fields: [subscriptionId], references: [id])
  periodStart         DateTime
  periodEnd           DateTime
  plan                Plan
  amountAzn           Decimal       @db.Decimal(10, 2)
  vatPercent          Int           @default(0)
  status              InvoiceStatus
  pdfPath             String?
  issuedAt            DateTime      @default(now())
  dueAt               DateTime?
  paidAt              DateTime?
  markedPaidByAdminId String?
  payments            Payment[]
  @@unique([subscriptionId, periodStart])
}

model Payment {
  id          String              @id @default(cuid())
  invoiceId   String
  invoice     Invoice             @relation(fields: [invoiceId], references: [id])
  provider    PaymentProviderKind
  externalRef String?
  status      PaymentStatus
  rawPayload  Json?
  createdAt   DateTime            @default(now())
}

model AuditLog {
  id         String   @id @default(cuid())
  actorId    String?
  action     String   // e.g. "auth.login", "admin.invoice.mark_paid"
  targetType String?
  targetId   String?
  metadata   Json?
  ip         String?
  createdAt  DateTime @default(now())
  @@index([actorId, createdAt])
}

model Notification {
  id               String              @id @default(cuid())
  recipientEmail   String
  type             String              // "booking_confirmed" | "booking_reminder" | ...
  language         Locale
  channel          NotificationChannel @default(EMAIL)
  status           NotificationStatus  @default(QUEUED)
  relatedBookingId String?
  relatedInvoiceId String?
  createdAt        DateTime            @default(now())
  @@index([relatedBookingId, type])
}
```

- [ ] **Step 2:** Add a raw-SQL migration step for the booking overlap guard (Prisma can't express exclusion constraints). In the generated migration append:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Booking" ADD CONSTRAINT booking_no_overlap
  EXCLUDE USING gist (
    COALESCE("staffId", "businessId") WITH =,
    tsrange("startsAt", "endsAt") WITH &&
  ) WHERE (status IN ('PENDING', 'CONFIRMED'));
```

- [ ] **Step 3:** `pnpm --filter @rezerval/api exec prisma migrate dev --name init` — verify it applies cleanly against dockerized Postgres.
- [ ] **Step 4:** Write `seed.ts`: one admin (`admin@rezerval.az`, password `admin1234!`, roles `[ADMIN]`), one demo business owner + business (category BARBER, 2 services, 1 staff member, Mon–Sat 09:00–18:00 with 13:00–14:00 break, subscription TRIAL/STANDARD), one demo customer. Run `prisma db seed`, verify rows via `prisma studio` or a count query.
- [ ] **Step 5:** Write a schema smoke test `apps/api/test/prisma.spec.ts`: creates two CONFIRMED bookings for the same staff with overlapping ranges, asserts the second insert throws (constraint violation). Run it, see PASS.
- [ ] **Step 6:** Commit: `feat(api): prisma schema, overlap constraint, seed`

### Task 1.3: Shared package — validation schemas & API types

**Files:**
- Create: `packages/shared/src/validation.ts`, `packages/shared/src/api-types.ts`, `packages/shared/src/i18n.ts`, `packages/shared/test/validation.spec.ts`
- Modify: `packages/shared/src/index.ts` (re-export all)

**Interfaces:**
- Produces (exact, consumed by both apps):

```ts
// validation.ts
export const phoneAzSchema: z.ZodString;      // /^\+994\d{9}$/
export const voenSchema: z.ZodString;         // /^\d{10}$/
export const finSchema: z.ZodString;          // /^[A-Z0-9]{7}$/
export const emailSchema: z.ZodString;
export const passwordSchema: z.ZodString;     // min 8
export const otpCodeSchema: z.ZodString;      // /^\d{6}$/
export const localeSchema: z.ZodEnum<["az","ru","en"]>;
export const registerStartSchema;             // { email }
export const registerVerifySchema;            // { email, code }
export const registerCompleteSchema;          // { email, code, password, fullName, phone, preferredLanguage, dateOfBirth?, gender? }
export const loginPasswordSchema;             // { email, password, rememberMe? }
export const businessRegistrationSchema;      // all Business wizard fields incl. services array, workingHours array
export const serviceSchema;                   // { nameAz, nameRu?, nameEn?, durationMin (5..480), priceAzn (>=0), bufferMin (0..120) }
export const workingHoursSchema;              // { weekday 0..6, startMin, endMin, breakStartMin?, breakEndMin? } with refine: start<end, break inside range
export const bookingCreateSchema;             // { businessSlug, serviceId, staffId?, startsAtIso, fin? }
// i18n.ts
export type LocalizedText = { az: string; ru?: string | null; en?: string | null };
export function pickLocalized(t: LocalizedText, locale: "az"|"ru"|"en"): string; // fallback az→ru→en per spec order from requested locale, az always last resort
// api-types.ts — request/response DTO types for every endpoint listed in tasks below (define as z.infer of the schemas plus response interfaces: SessionUser { id, email, fullName, roles, preferredLanguage, profileComplete }, SlotDto { startsAtIso, staffId? }, BookingDto, BusinessPublicDto, InvoiceDto, SubscriptionDto)
```

- [ ] **Step 1:** Write failing tests in `validation.spec.ts` (Vitest): valid/invalid phone (`+994501234567` ok, `+99450123456` fail), VÖEN, FIN, workingHours refinements (break outside range fails), `pickLocalized` fallback (ru requested with only az → az; en requested with ru+az → az per spec order az→ru→en — assert exact behavior: requested locale first, then az, then ru, then en).
- [ ] **Step 2:** Run: `pnpm --filter @rezerval/shared test` → FAIL (not implemented).
- [ ] **Step 3:** Implement all schemas + `pickLocalized`.
- [ ] **Step 4:** Run tests → PASS. `pnpm build` green.
- [ ] **Step 5:** Commit: `feat(shared): validation schemas, localized-text helper, api types`

### Task 1.4: API core plumbing — config, Prisma/Redis providers, audit, mailer

**Files:**
- Create: `apps/api/src/core/prisma.service.ts`, `core/redis.module.ts` (ioredis provider + BullMQ root config), `core/config.ts` (zod-validated env), `audit/audit.module.ts` + `audit.service.ts`, `notifications/mailer.service.ts`, `notifications/templates/` (base layout + `render(templateName, locale, params)` using simple TS template functions per locale)
- Test: `apps/api/src/audit/audit.service.spec.ts`, `notifications/mailer.service.spec.ts`

**Interfaces:**
- Produces:
  - `AuditService.log(entry: { actorId?: string; action: string; targetType?: string; targetId?: string; metadata?: object; ip?: string }): Promise<void>`
  - `MailerService.send(to: string, type: string, locale: Locale, params: Record<string, unknown>, related?: { bookingId?: string; invoiceId?: string }): Promise<void>` — creates a `Notification` row (QUEUED→SENT/FAILED), renders localized subject+html, sends via Nodemailer SMTP transport (env `SMTP_HOST/PORT/USER/PASS/FROM`; in test/dev with `SMTP_HOST` empty, log-only transport).
  - Template registry with types: `otp_code`, more added by later tasks. Each template = `{ subject: (p) => string, html: (p) => string }` per locale, az/ru/en all required.

- [ ] **Step 1:** Write failing tests: audit row persisted with all fields; mailer creates Notification row and marks SENT with stub transport; unknown template type throws.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Env config validated at boot with Zod (fail fast on missing `DATABASE_URL` etc.).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `feat(api): core providers, audit log, localized mailer`

### Task 1.5: OTP service

**Files:**
- Create: `apps/api/src/auth/otp.service.ts`, `auth/otp.service.spec.ts`

**Interfaces:**
- Produces:
  - `OtpService.request(email: string, purpose: OtpPurpose, ip: string): Promise<void>` — enforces 3-per-15-min per email AND per IP (Redis counters, keys `otp:req:email:<email>` / `otp:req:ip:<ip>`, 15-min TTL); throws `TooManyRequestsException` over limit; generates 6-digit code, stores SHA-256 hash with 10-min expiry, invalidates prior unconsumed codes for same email+purpose, sends `otp_code` email.
  - `OtpService.verify(email: string, purpose: OtpPurpose, code: string): Promise<boolean>` — max 5 attempts (increments `attemptCount`; over limit or expired/consumed → false), constant-time compare, marks `consumedAt` on success.

- [ ] **Step 1:** Write failing tests (use ioredis-mock + real Prisma against test DB): happy path request+verify; 4th request in window throws; 6th verify attempt fails even with correct code; expired code fails; second verify of consumed code fails; new request invalidates old code.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `feat(api): otp issue/verify with rate limits`

### Task 1.6: Registration, login, sessions

**Files:**
- Create: `apps/api/src/auth/auth.controller.ts`, `auth/auth.service.ts`, `auth/session.service.ts`, `auth/guards/session.guard.ts`, `auth/guards/roles.guard.ts` + `@Roles()` decorator, `auth/auth.e2e-spec.ts`

**Interfaces:**
- Produces endpoints (all under `/api/v1/auth`):
  - `POST /register/start` `{ email }` → 204 (sends OTP; 200 even if email exists — no enumeration)
  - `POST /register/verify` `{ email, code }` → `{ verified: true }` (does NOT consume — peeks validity via attempt-counted check; final consume happens in /register/complete which re-verifies)
  - `POST /register/complete` `{ email, code, password, fullName, phone, preferredLanguage, dateOfBirth?, gender? }` → creates User (roles `[CUSTOMER]`, `profileComplete: true`), consumes OTP, issues session → `{ user: SessionUser }` + Set-Cookie
  - `POST /login` `{ email, password, rememberMe? }` → session or 401. If user has `ADMIN` role → do NOT issue session; respond `{ requiresOtp: true }` and send ADMIN_2FA OTP (completed in Task 1.8).
  - `POST /login/otp/start` `{ email }` → 204; `POST /login/otp/complete` `{ email, code, rememberMe? }` → session
  - `POST /password-reset/start` `{ email }` → 204; `POST /password-reset/complete` `{ email, code, newPassword }` → 204
  - `POST /logout` → revokes session, clears cookie
  - `GET /me` → `{ user: SessionUser, impersonatedBy?: string }` or 401
  - `SessionService.issue(userId, rememberMe, impersonatedByAdminId?): Promise<{ token: string; expiresAt: Date }>`; `SessionGuard` reads cookie, loads session+user, rejects expired/disabled, attaches `req.user` & `req.session`; `RolesGuard` checks `@Roles("ADMIN")` etc.
  - Audit: `auth.login`, `auth.logout`, `auth.register` logged with ip.

- [ ] **Step 1:** Write failing e2e tests (supertest against test app + test DB): full register flow; login sets httpOnly cookie and `/me` works; wrong password 401; rememberMe expiry ≈30d vs ≈24h; disabled user 401; logout revokes; password reset changes password; admin login returns `requiresOtp` without cookie.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (argon2id hashing, token = 32 random bytes hex, store sha256). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `feat(api): email registration, login, sessions, password reset`

### Task 1.7: Google OAuth

**Files:**
- Create: `apps/api/src/auth/google.controller.ts`, `auth/google.service.ts`, `auth/google.e2e-spec.ts`

**Interfaces:**
- Produces: `GET /auth/google` (redirect to Google, `state` in Redis 10-min TTL) and `GET /auth/google/callback` — exchanges code (env `GOOGLE_CLIENT_ID/SECRET`, redirect URI `${API_ORIGIN}/api/v1/auth/google/callback`), then: match by googleId → login; else match by verified email → link googleId + login; else create User (`roles [CUSTOMER]`, `profileComplete false`, fullName from Google) + login. Redirect to `${WEB_ORIGIN}/auth/complete-profile` if `!profileComplete`, else `${WEB_ORIGIN}/dashboard`.
- Produces: `POST /auth/complete-profile` `{ phone, preferredLanguage, fullName?, dateOfBirth?, gender? }` (SessionGuard) → sets `profileComplete: true`.
- Google token exchange isolated in `GoogleService.exchangeCode(code): Promise<{ googleId, email, emailVerified, name }>` so tests can stub it.

- [ ] **Step 1:** Failing e2e tests with stubbed `exchangeCode`: new user created+session+redirect to complete-profile; existing email links googleId; complete-profile sets flag; unverified Google email → 403.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit: `feat(api): google oauth login/registration`

### Task 1.8: Admin 2FA + impersonation

**Files:**
- Create: `apps/api/src/auth/admin-auth.controller.ts`, `admin/admin-users.controller.ts` (+service), tests for both

**Interfaces:**
- Produces: `POST /auth/login/admin-otp` `{ email, code }` → completes admin login (only after password step set Redis flag `admin2fa:pending:<email>` 10-min TTL), issues session. Admin sessions always 24h (no rememberMe).
- Produces (all `@Roles("ADMIN")`, under `/api/v1/admin`): `POST /users` (create any user incl. admins — no self-registration path for ADMIN), `PATCH /users/:id` (edit, disable/enable), `GET /users?query=&role=&page=`, `POST /impersonate/:userId` → issues new session with `impersonatedByAdminId`, returns it as the cookie; `POST /impersonate/exit` → revokes impersonated session, re-issues admin session.
- Guard rule: sessions with `impersonatedByAdminId` set are denied on all `/admin/*` routes.
- Audit: `admin.user.create`, `admin.user.disable`, `admin.impersonate.start/exit`.

- [ ] **Step 1:** Failing e2e tests: admin password login → `requiresOtp` → OTP completes → cookie works; impersonation swaps identity in `/me` and includes `impersonatedBy`; impersonated session 403 on `/admin/users`; exit restores admin; all audit rows present.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): admin 2FA login, user management, impersonation`

### Task 1.9: Web shell, i18n, auth pages

**Files:**
- Create: `apps/web/src/i18n/` (next-intl config, `messages/az.json`, `ru.json`, `en.json`), `src/middleware.ts` (locale routing `/[locale]/...` + auth-aware redirects), `src/lib/api.ts` (typed fetch wrapper: server-side forwards cookies via `headers()`, client-side `credentials: "include"`; base `API_ORIGIN`), `src/components/` (shadcn button/input/form/card/toast set), layout with header + language switcher, pages: `/[locale]/(auth)/register`, `/login`, `/reset-password`, `/auth/complete-profile`, `/[locale]/dashboard` (role-aware stub: customer/business/admin panels come later)
- Test: `apps/web/src/lib/api.test.ts`, component test for register form validation (Vitest + Testing Library)

**Interfaces:**
- Consumes: all Task 1.6/1.7 endpoints; Zod schemas from `@rezerval/shared` power react-hook-form resolvers.
- Produces: `apiFetch<T>(path, init?): Promise<T>` (throws `ApiError` with parsed body); `useSessionUser()` via `GET /auth/me`; locale switcher persists choice to user profile when logged in (`PATCH /users/me/language` — add this tiny endpoint to api `users` module here: body `{ preferredLanguage }`).

- [ ] **Step 1:** next-intl setup, az default, seed message files with the auth-page strings (az real text, ru/en translated).
- [ ] **Step 2:** Failing component test: register form rejects invalid phone client-side using shared schema.
- [ ] **Step 3:** Build pages: register (3-step: email → OTP code → password+profile), login (password / "send me a code" OTP tab / Google button linking to `API_ORIGIN/api/v1/auth/google`), reset, complete-profile. Mobile-first.
- [ ] **Step 4:** Tests PASS; manual smoke: full register→login→logout against running api.
- [ ] **Step 5:** Commit: `feat(web): app shell, i18n, auth flows`

---

## Stage 2 — Business onboarding

### Task 2.1: Businesses module + subscription bootstrap

**Files:**
- Create: `apps/api/src/businesses/businesses.controller.ts`, `businesses.service.ts`, `slug.util.ts`, tests

**Interfaces:**
- Produces:
  - `POST /businesses` (SessionGuard) — body per `businessRegistrationSchema` (business fields + `plan: "STANDARD"|"PREMIUM"` + ≥1 service + working hours + optional staff). Transaction: create Business (slug from `slugify(publicName)` + numeric suffix on collision), Services, StaffMembers+StaffService, WorkingHours, Subscription `{ plan, status: TRIAL, trialEndsAt: addMonths(now,3), billingAnchorDay: dayOfMonth(now in Asia/Baku), currentPeriodEnd: addMonths(now,1) }`; add `BUSINESS_OWNER` to user roles. → `{ business: { id, slug } }`
  - `GET /businesses/mine` (owner) → full own business with services/staff/hours/subscription
  - `PATCH /businesses/mine` — editable settings: publicName, description*, address, logoPath, requireCustomerFin, autoConfirmBookings, cancellationPolicyHours, contact fields
  - `GET /public/businesses?category=&city=&query=&page=` → directory list (ACTIVE only, excludes test accounts) `BusinessPublicDto[]`
  - `GET /public/businesses/:slug` → public profile incl. active services (localized names via `pickLocalized`), staff names. LOCKED/READ_ONLY businesses: profile visible, flag `acceptingBookings: false`.
  - `OwnerGuard`: resolves `req.business` from session user; 403 if none.

- [ ] **Step 1:** Failing e2e tests: registration creates all rows atomically (bad service payload → nothing persisted); roles updated; slug collision gets `-2`; trial fields correct for a registration on e.g. 2026-01-17 (trialEndsAt 2026-04-17, anchorDay 17); directory filters work; test accounts hidden; read-only business shows `acceptingBookings: false`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): business registration, directory, owner settings`

### Task 2.2: Services, staff, working-hours management

**Files:**
- Create: `apps/api/src/services/services.controller.ts` (+service), `staff/staff.controller.ts` (+service), tests

**Interfaces:**
- Produces (all OwnerGuard, scoped to own business):
  - `POST/PATCH/DELETE /services/:id?` — delete = soft (`isActive:false`) when bookings exist, hard otherwise. Guard: cannot deactivate last active service.
  - `POST/PATCH/DELETE /staff/:id?` — body `{ name, serviceIds: string[] }`; delete soft when bookings exist.
  - `PUT /working-hours` — body `{ businessHours: WorkingHoursInput[], staffOverrides: { staffId, hours: WorkingHoursInput[] }[] }` — full replace per scope, validated by `workingHoursSchema`.

- [ ] **Step 1:** Failing tests: CRUD happy paths; last-service guard; soft-delete with existing booking; staff-service links replaced correctly; hours replace is atomic and validated (break outside window → 400, nothing changed).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): services, staff, working hours management`

### Task 2.3: Business registration wizard (web)

**Files:**
- Create: `apps/web/src/app/[locale]/business/register/` — multi-step wizard (Step 1 business+legal, Step 2 services, Step 3 hours, Step 4 staff optional, Step 5 policies+plan choice, review → submit)

**Interfaces:**
- Consumes: `POST /businesses`, shared `businessRegistrationSchema` (per-step partial validation with `.pick()`).

- [ ] **Step 1:** Failing component test: VÖEN field rejects 9 digits; step navigation blocks on invalid step.
- [ ] **Step 2:** Build wizard (state in a client component, react-hook-form per step, shadcn stepper pattern); success → redirect to `/[locale]/business` dashboard; show trial banner data from response.
- [ ] **Step 3:** Tests PASS + manual smoke end-to-end. **Step 4:** Commit: `feat(web): business registration wizard`

### Task 2.4: Business settings pages (web)

**Files:**
- Create: `apps/web/src/app/[locale]/business/settings/` — tabs: Profile, Services, Staff, Hours, Policies

**Interfaces:**
- Consumes: Task 2.1/2.2 endpoints.

- [ ] **Step 1:** Build tabs with optimistic toasts; services table (3-language name inputs, az required), staff editor with service checkboxes, weekly hours grid editor with per-staff override toggle, policies form (cancellation hours, auto-confirm, require FIN).
- [ ] **Step 2:** Component test: service form requires az name, allows empty ru/en. PASS.
- [ ] **Step 3:** Commit: `feat(web): business settings pages`

---

## Stage 3 — Booking core

### Task 3.1: Slot engine (pure)

**Files:**
- Create: `apps/api/src/scheduling/slot-engine.ts`, `scheduling/slot-engine.spec.ts`

**Interfaces:**
- Produces (pure functions, no I/O — everything passed in):

```ts
export interface WorkingHoursRow {
  weekday: number;                 // 0=Monday .. 6=Sunday, matching Prisma WorkingHours
  startMin: number; endMin: number;
  breakStartMin?: number | null; breakEndMin?: number | null;
}
export interface SlotQuery {
  date: string;                    // "2026-07-21" Asia/Baku calendar date
  service: { durationMin: number; bufferMin: number };
  staffCandidates: Array<{ staffId: string | null; hours: WorkingHoursRow[] }>;
                                   // staffId null = business-level (no staff)
  existingBookings: Array<{ staffId: string | null; startsAt: Date; endsAt: Date }>;
                                   // PENDING+CONFIRMED for that day
  now: Date;
}
export interface Slot { startsAt: Date; endsAt: Date; staffId: string | null }
export function computeSlots(q: SlotQuery): Slot[];    // 15-min grid, per spec §7; "any staff" = union, dedup by startsAt keeping least-loaded staff
export function pickLeastLoaded(staffIds: string[], existing: {staffId: string|null}[]): string;
```

- [ ] **Step 1:** Write the failing test suite FIRST — this is the deepest unit-tested file: grid alignment (09:00 open → slots 09:00, 09:15…); slot end (duration+buffer) must fit before closing; breaks excluded; existing booking blocks overlapping candidates only; past slots excluded (`now` mid-day); staff override hours beat business hours; any-staff union dedups and assigns least-loaded; empty hours → `[]`; property test (fast-check): no returned slot ever overlaps an existing booking for same staff.
- [ ] **Step 2:** FAIL. **Step 3:** Implement with date-fns-tz (`Asia/Baku`). **Step 4:** PASS. **Step 5:** Commit: `feat(api): slot computation engine`

### Task 3.2: Bookings API

**Files:**
- Create: `apps/api/src/bookings/bookings.controller.ts`, `bookings.service.ts`, `scheduling/availability.service.ts` (loads data, calls slot engine), tests

**Interfaces:**
- Produces:
  - `GET /public/businesses/:slug/slots?serviceId=&date=&staffId?=` → `SlotDto[]` (empty + `acceptingBookings:false` when business not ACTIVE)
  - `POST /bookings` (SessionGuard) `{ businessSlug, serviceId, staffId?, startsAtIso, fin? }` — validates business ACTIVE, recomputes slot validity in a serializable transaction, relies on DB exclusion constraint as final guard (map constraint violation → 409 `SLOT_TAKEN` with 3 nearest alternative slots in `details.alternatives`); stores price snapshot; FIN: if business requires and user has none stored and none provided → 400 `FIN_REQUIRED`; provided fin encrypts to user + sets `finProvidedAt`. Status = business.autoConfirmBookings ? CONFIRMED : PENDING. Fires notifications (Task 3.3 service interface — stub until merged).
  - `POST /bookings/:id/cancel` — customer (policy window: `now < startsAt - cancellationPolicyHours`, else 403 `POLICY_WINDOW`) or owner (always). Sets respective status.
  - `POST /bookings/:id/reschedule` `{ startsAtIso, staffId? }` — same window rule for customers; atomic: cancel+create in one transaction, keeps price snapshot.
  - Owner endpoints: `GET /business/bookings?from=&to=` (calendar feed), `POST /business/bookings` (walk-in: `{ serviceId, staffId?, startsAtIso, walkInName, walkInPhone }`), `POST /bookings/:id/confirm|complete|no-show` with legal transitions only (PENDING→CONFIRMED; CONFIRMED→COMPLETED/NO_SHOW) else 409.
  - Customer: `GET /bookings/mine?scope=upcoming|past`.

- [ ] **Step 1:** Failing e2e tests: slot list matches engine for seeded business; booking happy path auto-confirm & manual-confirm variants; concurrent double-book race (two parallel requests, exactly one 201 one 409-with-alternatives — use `Promise.all`); policy-window cancel allowed/blocked at boundary; reschedule atomicity (failure rolls back cancel); FIN required flow; walk-in creation; illegal transition 409; read-only business → 409 `NOT_ACCEPTING`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): bookings with race-safe creation, cancel/reschedule, walk-ins`

### Task 3.3: Booking notifications

**Files:**
- Create: `apps/api/src/notifications/booking-notifications.service.ts`, `notifications/reminder.processor.ts` (BullMQ queue `reminders`), templates `booking_confirmed`, `booking_request_owner`, `booking_reminder`, `booking_cancelled_customer`, `booking_cancelled_business`, tests

**Interfaces:**
- Produces: `BookingNotificationsService.onCreated(bookingId)`, `.onStatusChange(bookingId, prev, next)` — called by BookingsService (replace Task 3.2 stub). Rules: CONFIRMED → confirmation email to customer (skip walk-ins, they have no email) + schedule reminder job delayed to `startsAt - 24h` (skip if <24h away); PENDING → `booking_request_owner` to owner; any cancellation → notices both directions; reminder processor re-checks booking still CONFIRMED before sending; `Notification` @@index used to dedupe (never send same type twice per booking).
- All emails in recipient's `preferredLanguage` (owner = owner user's language), az templates as source + ru/en.

- [ ] **Step 1:** Failing tests: created-CONFIRMED sends confirmation + enqueues reminder with correct delay (assert via BullMQ getDelayed); cancellation cancels pending reminder job (store jobId `reminder:<bookingId>`); reminder skipped if booking cancelled meanwhile; dedupe works; walk-in sends nothing to customer.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): booking email notifications and 24h reminders`

### Task 3.4: Public directory + booking flow (web)

**Files:**
- Create: `apps/web/src/app/[locale]/(public)/page.tsx` (directory: category+city search), `b/[slug]/page.tsx` (business page: services list localized, staff, description), `b/[slug]/book/` (client flow: service → staff("anyone" option) → date picker + slot grid → auth gate (inline login/OTP modal preserving selection in sessionStorage) → confirm screen with FIN field when flagged → success page)

**Interfaces:**
- Consumes: `GET /public/businesses*`, `GET .../slots`, `POST /bookings`.

- [ ] **Step 1:** Build pages mobile-first; slot grid shows Asia/Baku times; 409 SLOT_TAKEN renders alternatives inline; `acceptingBookings:false` shows "temporarily unavailable" instead of slot search.
- [ ] **Step 2:** Component tests: slot selection survives the login modal round-trip (sessionStorage restore); FIN input appears only when business requires and profile lacks it. PASS.
- [ ] **Step 3:** Commit: `feat(web): public directory and booking flow`

### Task 3.5: Business calendar (web)

**Files:**
- Create: `apps/web/src/app/[locale]/business/calendar/` — custom day/week grid (CSS grid, 15-min rows; no calendar library), booking cards colored by status, drag-to-reschedule (pointer events → `POST reschedule`), click card → action sheet (confirm/complete/no-show/cancel per legal transitions), click empty cell → walk-in dialog (name+phone+service+staff)

**Interfaces:**
- Consumes: Task 3.2 owner endpoints.

- [ ] **Step 1:** Build grid + interactions; optimistic updates with rollback on API error toast.
- [ ] **Step 2:** Component tests: transition menu only offers legal actions per status; drag emits correct new startsAtIso. PASS.
- [ ] **Step 3:** Commit: `feat(web): business calendar with drag reschedule and walk-ins`

### Task 3.6: Customer dashboard (web)

**Files:**
- Create: `apps/web/src/app/[locale]/(customer)/appointments/page.tsx` (upcoming/past tabs, cancel & reschedule actions gated by policy window shown as "cancellable until dd.MM.yyyy HH:mm"), profile page (edit name/phone/language/password)

- [ ] **Step 1:** Build pages; reschedule reuses the slot-grid component from 3.4.
- [ ] **Step 2:** Component test: cancel button disabled past policy window. PASS.
- [ ] **Step 3:** Commit: `feat(web): customer appointments and profile`

---

## Stage 4 — Billing (parallel to Stage 3 after 2.1)

### Task 4.1: Billing engine core

**Files:**
- Create: `apps/api/src/billing/billing-math.ts` (pure), `billing/invoicing.service.ts`, `billing/invoicing.processor.ts` (BullMQ repeatable job, daily 05:00 Asia/Baku), `billing/billing-math.spec.ts`, `billing/invoicing.service.spec.ts`

**Interfaces:**
- Produces (pure, exhaustively tested):

```ts
export function billingDateForMonth(anchorDay: number, year: number, monthIdx0: number): Date;
  // anchor 31 + April → Apr 30; anchor 29/30/31 + Feb → Feb 28/29. Returns Asia/Baku midnight as UTC Date.
export function isBillingDay(anchorDay: number, todayBaku: { y: number; m: number; d: number }): boolean;
export function trialMonthNumber(trialEndsAt: Date, periodStart: Date, registrationLikeAnchor: Date): number | null;
  // 1..3 during trial, null after
export function invoiceAmount(plan: Plan, discountPercent: number, inTrial: boolean): Decimal; // trial → 0.00
export function nextInvoiceNumber(year: number, seq: number): string; // "INV-2026-000123"
```

  - `InvoicingService.runDaily(now: Date): Promise<{ created: number }>` — for every subscription where `isBillingDay(anchorDay, todayBaku)`: apply `pendingPlan` if set (becomes `plan`, clear pending), compute period `[today, billingDateForMonth(next month))`, create Invoice idempotently (`@@unique(subscriptionId, periodStart)` — catch P2002, skip), amount via `invoiceAmount`, status FREE_PERIOD (trial) or UNPAID (`dueAt = issuedAt + 7d`), transition subscription TRIAL→ACTIVE when trial just ended, update `currentPeriodEnd`. Number from a Postgres sequence `invoice_seq_<year>` (create on demand in a transaction).
  - Yearly sequence: numbers restart at 000001 each calendar year.

- [ ] **Step 1:** Failing unit tests for billing-math: anchor 17 normal; anchor 31 → Apr 30, Feb 28, Feb 29 (2028); trial months 1/2/3 boundaries at exact dates; discount 20% on PREMIUM → 40.00; trial always 0.00. Failing service tests: double `runDaily` same day creates exactly one invoice per sub; pendingPlan applied once; trial invoice has FREE_PERIOD + localized note params (month N of 3, first payment date passed to template later); post-trial UNPAID with dueAt.
- [ ] **Step 2:** FAIL. **Step 3:** Implement + register repeatable BullMQ job (cron `0 5 * * *` TZ Asia/Baku). **Step 4:** PASS. **Step 5:** Commit: `feat(api): billing engine — trial math, idempotent monthly invoicing`

### Task 4.2: Invoice PDF + email + endpoints

**Files:**
- Create: `apps/api/src/billing/invoice-pdf.service.ts`, `billing/templates/invoice.html.ts` (localized HTML template fn), `billing/invoices.controller.ts`, `notifications/templates` add `invoice_issued`, tests

**Interfaces:**
- Produces: `InvoicePdfService.render(invoiceId): Promise<string /* pdfPath */>` — HTML → PDF via Playwright chromium (`page.pdf`), stored `storage/invoices/<businessId>/<number>.pdf`; template: platform details (BRAND), business legalName+VÖEN, period, plan, amount, VAT line, status; FREE_PERIOD shows the localized trial note ("Pulsuz sınaq müddəti — 2-ci ay / 3. Ödənişli dövr dd.MM.yyyy tarixindən başlayır." + ru/en equivalents) in owner's language.
- Produces: `GET /billing/invoices` (owner list), `GET /billing/invoices/:id/pdf` (owner or admin; streams file, 403 otherwise), `GET /billing/subscription` → `SubscriptionDto` incl. banner fields `{ freeMonthsLeft, firstPaymentDate, firstPaymentAmount }` during trial.
- InvoicingService (4.1) now calls render + `MailerService.send(owner, "invoice_issued", …, { invoiceId })` after creation.

- [ ] **Step 1:** Failing tests: render produces a nonempty PDF file with pdfPath persisted; access control on the download route; subscription banner math (registered 17.07 → "2 free months left, first payment 30 AZN on 17.10.2026" params).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): invoice PDF generation, delivery, owner endpoints`

### Task 4.3: Payments — placeholder provider + manual admin path

**Files:**
- Create: `apps/api/src/payments/payment-provider.interface.ts`, `payments/providers/placeholder-azbank.provider.ts`, `payments/payments.controller.ts` (+service), `admin/admin-billing.controller.ts` (+service), tests

**Interfaces:**
- Produces:

```ts
export interface PaymentProvider {
  createPaymentSession(invoice: Invoice): Promise<{ redirectUrl: string; externalRef: string }>;
  verifyCallback(payload: unknown, signatureHeader?: string): Promise<{ externalRef: string; status: "SUCCEEDED" | "FAILED" }>;
  refund(payment: Payment): Promise<{ status: "REFUNDED" }>;
}
```

  - `PlaceholderAzBankProvider` — clearly marked stubs: `createPaymentSession` throws `PaymentProviderNotConfiguredError` unless env `AZBANK_API_KEY` set; file header comment explains what to plug in.
  - `POST /billing/invoices/:id/pay` (owner) → 503 `PAYMENT_NOT_AVAILABLE` while placeholder unconfigured (UI shows "pay by contacting us / bank transfer" message).
  - `POST /payments/callback/azbank` — public webhook route calling `verifyCallback`, then marks invoice PAID + reactivation hook (4.4).
  - Admin (`@Roles("ADMIN")`): `POST /admin/invoices/:id/mark-paid` (creates MANUAL Payment, sets PAID+paidAt+markedPaidByAdminId, triggers reactivation), `POST /admin/invoices/:id/void`, `POST /admin/subscriptions/:id/extend-trial { months }`, `POST /admin/subscriptions/:id/discount { percent }`, `POST /admin/businesses { …, tier, withTrial, isTestAccount }`. All audit-logged.

- [ ] **Step 1:** Failing tests: pay 503 when unconfigured; mark-paid full effect chain incl. audit row; void; extend-trial moves trialEndsAt; admin-created business without trial goes straight ACTIVE with correct anchor.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): payment provider interface, placeholder, admin billing powers`

### Task 4.4: Dunning — grace, lockout, reactivation

**Files:**
- Create: `apps/api/src/billing/dunning.service.ts` (called from the same daily processor after invoicing), templates `payment_warning`, `account_locked`, `account_reactivated`, tests

**Interfaces:**
- Produces: `DunningService.runDaily(now): Promise<void>` — grace runs from invoice issue date. As an UNPAID invoice ages: day 1 & 4 → `payment_warning` email (dedupe via Notification log, types `payment_warning_1`, `payment_warning_4`), subscription → GRACE on day 1; day 7 → invoice OVERDUE, subscription LOCKED, business.status READ_ONLY, `account_locked` email. Reactivation (invoked by mark-paid/webhook): invoice PAID → subscription ACTIVE, business ACTIVE, `account_reactivated` email — instant, not waiting for the daily run.
- READ_ONLY enforcement already exists (Tasks 2.1/3.2: `acceptingBookings:false`, booking create 409) — add an integration test here proving the full chain.

- [ ] **Step 1:** Failing tests (inject `now`): day-by-day simulation over 8 days asserts warning days 1/4 exactly once each, GRACE then LOCKED+READ_ONLY on day 7; mark-paid on day 5 → never locks, ACTIVE restored; locked business slot search returns not-accepting; reactivation instant.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): dunning — grace warnings, lockout, instant reactivation`

### Task 4.5: Billing UI (web)

**Files:**
- Create: `apps/web/src/app/[locale]/business/billing/page.tsx` (plan card + change-plan dialog (`POST /billing/change-plan { plan }` — add endpoint in 4.1 service: sets pendingPlan, no-op if same), invoice table with status badges + PDF download, trial banner component reused in business dashboard layout), `apps/web/src/app/[locale]/admin/billing/` (invoice list w/ filters, mark-paid/void buttons, subscription tools: extend trial, discount, create business form)

- [ ] **Step 1:** Build pages; trial banner shows "N free months left, first payment X AZN on dd.MM.yyyy"; LOCKED state shows prominent red banner with reactivation info.
- [ ] **Step 2:** Component tests: banner renders from SubscriptionDto fixtures for trial/grace/locked states. PASS.
- [ ] **Step 3:** Commit: `feat(web): billing pages for owners and admin`

---

## Stage 5 — Reporting, admin dashboard, polish

### Task 5.1: Excel export (Premium)

**Files:**
- Create: `apps/api/src/reports/excel-report.service.ts`, `reports/reports.controller.ts`, `reports/reports.processor.ts` (BullMQ queue `reports`), `reports/plan.guard.ts` (`PremiumGuard`: subscription plan PREMIUM, or TRIAL with plan PREMIUM), tests

**Interfaces:**
- Produces: `POST /reports/excel { from, to }` (OwnerGuard+PremiumGuard) → `{ jobId }`; `GET /reports/jobs/:id` → `{ status: "pending"|"done"|"failed", downloadUrl? }`; `GET /reports/download/:fileId` (auth: own business only). ExcelJS workbook: sheet "Appointments" (date, time, service (az name), staff, customer name, phone, status, price) + sheet "Summary" (totals by service / staff / status, revenue = sum of COMPLETED prices, note row stating that).
- File storage `storage/reports/<businessId>/…`, filenames `report_<from>_<to>.xlsx`.

- [ ] **Step 1:** Failing tests: PremiumGuard blocks STANDARD-paid but allows PREMIUM-trial; generated workbook parsed back (exceljs read) → row count and summary revenue correct against fixtures (incl. walk-in row using walkInName); cross-business download 403.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit: `feat(api): premium excel export`

### Task 5.2: PDF report (Premium)

**Files:**
- Create: `apps/api/src/reports/pdf-report.service.ts`, `reports/templates/report.html.ts` (cover: logo+period; KPI blocks: total, completion rate, no-show rate, revenue; inline SVG charts: appointments-per-week bar chart, top-5-services horizontal bars — write two small pure SVG-string builders `barChartSvg(data)`, `hbarChartSvg(data)` with tests; appointment table), route `POST /reports/pdf { from, to }` same job pattern as 5.1

- [ ] **Step 1:** Failing tests: KPI math from fixtures (completion rate = COMPLETED / (COMPLETED+NO_SHOW+CANCELLED_*+CONFIRMED past), define precisely: denominator = all bookings in range except PENDING; assert exact percentages); SVG builders produce valid, data-proportional output; end-to-end job produces nonempty PDF; localized to owner language.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (render via the Playwright service from 4.2 — extract shared `HtmlToPdfService` if not already shared; refactor 4.2 to use it in this task). **Step 4:** PASS. **Step 5:** Commit: `feat(api): premium branded pdf report`

### Task 5.3: Admin dashboard + platform stats

**Files:**
- Create: `apps/api/src/admin/admin-stats.controller.ts` (+service, tests), `apps/web/src/app/[locale]/admin/page.tsx` + subpages (users, businesses, invoices already partly in 4.5 — consolidate nav)

**Interfaces:**
- Produces: `GET /admin/stats?month=YYYY-MM` → `{ businessesByStatus, businessesByPlan, mrr, invoiceStatusBreakdown, churn }` — MRR = sum of plan price minus discount over ACTIVE subs; churn = count LOCKED or DISABLED that month; **all excluding isTestAccount**. Web: stat cards + tables, audit-log viewer page (`GET /admin/audit?page=&actor=&action=`).

- [ ] **Step 1:** Failing tests: stats math vs fixtures, test accounts excluded everywhere. **Step 2:** FAIL. **Step 3:** Implement api + pages. **Step 4:** PASS. **Step 5:** Commit: `feat: admin dashboard and platform stats`

### Task 5.4: Full i18n pass + E2E suite

**Files:**
- Modify: all `apps/web/src/i18n/messages/*.json` (complete az source, full ru/en translations; no hardcoded UI strings — add eslint rule `no-literal-strings` scoped to app dir or grep-audit), all api templates reviewed for az/ru/en completeness
- Create: `apps/web/e2e/` Playwright suite + `playwright.config.ts` (spins up api+web against test DB)

**E2E scenarios (each its own spec file):**
1. `register-book-cancel.spec.ts` — customer registers (OTP via test-mode mailer inbox endpoint `GET /api/v1/test/last-otp?email=` — add guarded test-only controller enabled by `NODE_ENV=test`), books at seeded business, sees it in dashboard, cancels within window.
2. `owner-flow.spec.ts` — owner registers business via wizard, sets manual confirm, receives booking request, confirms, marks completed on calendar.
3. `billing.spec.ts` — time-travel helper endpoint (test-only: `POST /api/v1/test/advance-invoicing { simulatedDate }` calling `runDaily`) generates a 0-AZN trial invoice, banner shows correct months left, PDF downloads.
4. `locale.spec.ts` — switch az→ru→en on public page, booking confirmation email rendered in customer's language (assert via test inbox).

- [ ] **Step 1:** Translation audit: grep for hardcoded strings, fill all three message files.
- [ ] **Step 2:** Build test-only controller (404 in non-test env — guard with config check + module exclusion in prod build) and Playwright config.
- [ ] **Step 3:** Write and run each spec — all PASS.
- [ ] **Step 4:** Commit: `feat: full i18n coverage and e2e suite`

---

## Post-plan verification checklist (final gate)

- [ ] `pnpm build && pnpm lint && pnpm test` green at repo root
- [ ] Seed + manual smoke of all four E2E journeys in a real browser
- [ ] Spec cross-check: every numbered spec section §1–§12 maps to shipped behavior
- [ ] `.env.example` complete; README quickstart (docker compose up, migrate, seed, dev) written
