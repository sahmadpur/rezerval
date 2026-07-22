# Deploying RezervAl with Docker Compose

The whole stack (Postgres, Redis, the NestJS API, the Next.js web app) runs
with `docker compose up`. BullMQ workers run **in-process** inside the `api`
container -- there's no separate worker service.

## Quickstart

```sh
git clone <repo> rezerval && cd rezerval
cp .env.example .env
# Edit .env if you want -- the defaults (including the dev-only
# FIN_ENCRYPTION_KEY) work out of the box for a local/demo stack.

docker compose up -d --build
# api runs `prisma migrate deploy` on startup; the schema is applied
# automatically. Nothing is seeded.

# Optional: load demo data (an admin, a business owner, sample bookings...)
docker compose exec api npx prisma db seed
```

Then:
- Web: http://localhost:3000
- API: http://localhost:3001/api/v1 (health: http://localhost:3001/api/v1/health)

## Services

| Service | Image / build | Port(s) | Depends on | Notes |
|---|---|---|---|---|
| `db` | `postgres:16` | 5432 | – | `pg_isready` healthcheck. Data in `rezerval_db_data` volume. |
| `redis` | `redis:7` | 6379 | – | `redis-cli ping` healthcheck. In-memory (no volume). |
| `api` | `apps/api/Dockerfile` | 3001 | `db` (healthy), `redis` (healthy) | NestJS + in-process BullMQ workers + Playwright/Chromium (invoice + report PDFs). Runs `prisma migrate deploy` then `node dist/main.js` on start (see `apps/api/docker-entrypoint.sh`). Generated PDFs/xlsx in `rezerval_storage` volume. |
| `web` | `apps/web/Dockerfile` | 3000 | `api` (healthy) | Next.js standalone server. `NEXT_PUBLIC_API_ORIGIN` is baked in at **build** time. |

## Environment variables

Copy `.env.example` to `.env` at the repo root; Docker Compose loads it
automatically. Full var reference: `apps/api/.env.example` (comments there
apply verbatim; the containerized defaults below just point things at the
compose network instead of `localhost`).

| Var | Used by | Default (`.env.example`) | Notes |
|---|---|---|---|
| `DATABASE_URL` | api | *(fixed, not in `.env`)* | Hardcoded in `docker-compose.yml` to `postgresql://postgres:postgres@db:5432/rezerval` -- the compose network topology, not user-configurable here. |
| `REDIS_URL` | api | *(fixed, not in `.env`)* | Hardcoded to `redis://redis:6379`, same reasoning. |
| `API_PORT` | api, compose port mapping | `3001` | |
| `WEB_ORIGIN` | api (CORS/redirects) | `http://localhost:3000` | |
| `API_ORIGIN` | api (absolute links, e.g. emails) | `http://localhost:3001` | |
| `NEXT_PUBLIC_API_ORIGIN` | web **(build-time only)** | `http://localhost:3001` | Inlined into the client JS bundle by `next build`. Changing it requires `docker compose up -d --build web`; setting it in `.env` alone does nothing for an already-built image. |
| `SMTP_HOST`/`PORT`/`USER`/`PASS`/`FROM` | api | empty | Empty `SMTP_HOST` -> log-only mail transport (no real email sent; used by default). |
| `GOOGLE_CLIENT_ID`/`SECRET` | api | empty | Optional Google OAuth. |
| `VAT_PERCENT` | api | `0` | Whole-number percent on invoices. |
| `AZBANK_API_KEY` | api | empty | No real AzBank integration exists yet; payment endpoints 503 while unset. |
| `STORAGE_DIR` | api | `/app/storage` | Where invoice/report PDFs and xlsx exports are written; matches the `rezerval_storage` volume mount. Don't change without updating the mount too. |
| `FIN_ENCRYPTION_KEY` | api | dev/test key (see `.env.example`) | AES-256-GCM key (32-byte hex) encrypting `User.finEncrypted`. Compose **requires** this var to be set (fails fast with a clear error if missing) -- generate a real one for anything beyond local/demo use: `openssl rand -hex 32`. |

## Volumes / backups

- `rezerval_db_data` -- Postgres data directory.
- `rezerval_storage` -- generated invoice/report PDFs and xlsx exports (`STORAGE_DIR`).

Backup the database:

```sh
docker compose exec db pg_dump -U postgres rezerval > backup-$(date +%F).sql
```

Restore:

```sh
docker compose exec -T db psql -U postgres rezerval < backup-2026-07-22.sql
```

Backup generated files (just a tar of the volume):

```sh
docker run --rm -v rezerval_storage:/data -v "$PWD":/backup alpine \
  tar czf /backup/storage-$(date +%F).tgz -C /data .
```

## Rebuild / update

```sh
git pull
docker compose up -d --build        # rebuilds api + web, applies pending migrations on api start
docker compose exec api npx prisma db seed   # only if you want to (re-)seed demo data
```

Rebuild a single service (e.g. after only touching the web app):

```sh
docker compose up -d --build web
```

## Local (non-Docker) development

Unchanged: `db`/`redis` still run via `docker compose up db redis` (ports
published to `localhost:5432`/`localhost:6379` as before), and `apps/api` /
`apps/web` run directly on the host with `pnpm dev` against
`apps/api/.env` / `apps/web/.env` (see each app's `.env.example`).

## Known trade-offs / things to know

- The `api` runtime image is `node:20-slim` with Chromium's OS-level
  dependencies apt-installed and `npx playwright install chromium` run at
  build time (see the comment in `apps/api/Dockerfile`). The official
  `mcr.microsoft.com/playwright:v1.61.1-jammy` image was tried first and is
  arguably the more correct choice (browser prebuilt, versions guaranteed to
  match) -- it just pulled at ~400KB/s in the environment this was built in,
  making it impractical. If pulling that registry is fast for you, swapping
  the runtime `FROM` line back is a valid alternative; otherwise, bump the
  apt package list / re-run `playwright install chromium` whenever
  `apps/api/package.json`'s `playwright` version changes.
- The `api` image ships its full `node_modules` (including devDependencies),
  not just production ones, so `prisma` (CLI) and `ts-node` are available at
  runtime for `prisma migrate deploy` and the manual `prisma db seed`
  command without a separate prod-only install step. This trades some image
  size for build simplicity/robustness in a pnpm-workspace context.
- Seeding is never automatic -- only `prisma migrate deploy` runs on
  container start. Run `docker compose exec api npx prisma db seed`
  explicitly when you want demo data.


## Make a User - Admin
- Change the admin account's email:
`docker compose exec db psql -U postgres -d rezerval -c "UPDATE \"User\" SET email='new@email.com' WHERE email='old@email.com' RETURNING id, email, roles;"`

- Make an existing user an admin (grant ADMIN role by email):
`docker compose exec db psql -U postgres -d rezerval -c "UPDATE \"User\" SET roles = array_append(roles, 'ADMIN'::\"Role\") WHERE email='user@email.com' AND NOT ('ADMIN' = ANY(roles)) RETURNING id, email, roles;"`