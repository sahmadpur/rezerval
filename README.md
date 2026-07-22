# RezervAl

Appointment booking platform for small businesses in Azerbaijan (barbershops,
clinics, tutors, ...). Monorepo: NestJS API (`apps/api`), Next.js web app
(`apps/web`), shared TypeScript package (`packages/shared`).

## Prerequisites

- Node.js >= 20
- pnpm >= 9 (`corepack enable` or `npm i -g pnpm`)
- Docker (for local Postgres + Redis)

## Quickstart

```bash
# 1. Start Postgres + Redis
docker compose up -d

# 2. Install dependencies (all workspaces)
pnpm install

# 3. Configure env vars
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
# apps/api/.env.example ships with working defaults for local dev (including
# a fixed dev-only FIN_ENCRYPTION_KEY) -- edit only if you need to change a
# port or point at a non-default DB/Redis.

# 4. Run migrations and seed demo data
pnpm --filter @rezerval/api prisma:migrate
pnpm --filter @rezerval/api prisma:seed

# 5. Run both apps
pnpm dev
```

- Web: http://localhost:3000
- API: http://localhost:3001/api/v1 (health check: `/api/v1/health`)

### Seeded demo accounts (`prisma:seed`)

| Role     | Email                  | Password       | Notes                                    |
|----------|-------------------------|----------------|-------------------------------------------|
| Admin    | `admin@rezerval.az`     | `admin1234!`   | Password login requires a 2nd-factor OTP  |
| Owner    | `owner@rezerval.az`     | `owner1234!`   | Owns `demo-barbershop`, STANDARD/TRIAL     |
| Customer | `customer@rezerval.az`  | `customer1234!`| Plain customer account                    |

The demo business (`demo-barbershop`) is marked `isTestAccount: true`, so it
never appears in the public directory's search/browse listing -- only when
reached directly at `/b/demo-barbershop` (or via `/business/*` as its owner).

## Tests

```bash
# API unit tests
pnpm --filter @rezerval/api test

# API e2e tests (needs docker-compose's Postgres/Redis up, apps/api/.env complete)
pnpm --filter @rezerval/api test:e2e

# Web unit tests
pnpm --filter @rezerval/web test

# Web production build
pnpm --filter @rezerval/web build

# Playwright E2E suite (boots the api with ENABLE_TEST_SUPPORT=1 and the web
# dev server itself -- see apps/web/playwright.config.ts)
pnpm --filter @rezerval/web test:e2e
# (first run only: pnpm --filter @rezerval/web exec playwright install chromium)
```

Or, from the repo root: `pnpm test` (fans out to every workspace via Turbo).

## Environment variables

### `apps/api/.env` (copy from `apps/api/.env.example`)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | — | Postgres connection string. |
| `REDIS_URL` | yes | — | Redis connection string (shared client + BullMQ). |
| `API_PORT` | no | `3001` | Port the Nest API listens on. |
| `WEB_ORIGIN` | yes | — | Web app origin; used for CORS (`app.enableCors`) and redirect allow-lists. |
| `API_ORIGIN` | yes | — | This API's own public origin (absolute links, e.g. in emails). |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | no | empty | Real SMTP transport. Leave `SMTP_HOST` empty for the log-only mail transport (default for dev/test: no real send, subject is logged, `Notification` still marked SENT). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | no | empty | Google OAuth login. Empty -> `/auth/google` still builds a consent URL but the token exchange fails. |
| `VAT_PERCENT` | no | `0` | VAT rate applied to invoices (whole-number percent). |
| `STORAGE_DIR` | no | `./storage` | Base directory for generated files (invoice PDFs). |
| `AZBANK_API_KEY` | no | empty | AzBank payment gateway credential. Empty -> `POST /billing/invoices/:id/pay` answers `503 PAYMENT_NOT_AVAILABLE` (no real integration yet). |
| `FIN_ENCRYPTION_KEY` | no | dev-only fixed key in `.env.example` | AES-256-GCM key (32-byte hex) encrypting `User.finEncrypted` at rest. Only exercised once a business with `requireCustomerFin: true` takes a booking that needs it. Generate a real one via `openssl rand -hex 32` for any non-local environment. |
| `ENABLE_TEST_SUPPORT` | no | unset | Mounts the test-only `/api/v1/test/*` routes (OTP/mail inspection, billing time-travel) used by the Playwright suite. Leave unset outside test environments -- automatically on regardless of this flag when `NODE_ENV=test` (i.e. every `jest` run). |

### `apps/web/.env.local` (copy from `apps/web/.env.example`)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_API_ORIGIN` | yes | — | Public origin of the API. Read client- and server-side; must be `NEXT_PUBLIC_`-prefixed to reach the browser bundle. |

## Repo layout

```
apps/api/       NestJS API (Prisma/Postgres, Redis/BullMQ, argon2, etc.)
apps/web/       Next.js app (App Router, next-intl, Tailwind)
  e2e/          Playwright E2E specs (apps/web/playwright.config.ts)
packages/shared/  Shared TypeScript types/schemas/branding constants
docker-compose.yml  Local Postgres + Redis
```

Locales: `az` (default/source), `ru`, `en` -- see `apps/web/src/messages/*.json`
and `apps/web/src/messages/parity.test.ts` (guards key-set parity across all
three). Platform name/domain come only from `packages/shared/src/branding.ts`
(`BRAND_NAME`, `BRAND_DOMAIN`) -- never hardcoded elsewhere.
