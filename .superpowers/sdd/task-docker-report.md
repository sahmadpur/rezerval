# Task: Containerize the RezervAl stack (`docker compose up`)

Worktree branch: `worktree-agent-afcf20d836007032d`

## What was built

- `apps/api/Dockerfile` -- multi-stage NestJS build.
  - `builder` (node:20-slim): `pnpm install --frozen-lockfile --filter
    "@rezerval/api..."` (workspace-filtered: only `@rezerval/api` +
    `@rezerval/shared`, not `apps/web`), `pnpm --filter @rezerval/shared
    build`, `pnpm --filter @rezerval/api exec prisma generate`, `pnpm
    --filter @rezerval/api build` (`nest build`). apt `python3 make g++
    openssl ca-certificates` for argon2's native rebuild fallback + Prisma
    engine TLS.
  - `runtime` (node:20-slim -- see "Playwright base image" below): copies
    `node_modules`, `packages/shared`, `apps/api` (dist + prisma + source)
    wholesale from `builder`, plus root `package.json`/`pnpm-lock.yaml`/
    `pnpm-workspace.yaml`/`tsconfig.base.json` (the last one is required --
    `apps/api/tsconfig.json` has `extends: "../../tsconfig.base.json"`, and
    `ts-node` reads it when running the seed script). apt-installs
    Chromium's OS deps, runs `npx playwright install chromium`. Entrypoint
    `apps/api/docker-entrypoint.sh` (`prisma migrate deploy` then `node
    dist/src/main.js`). `HEALTHCHECK` hits `/api/v1/health` via Node's
    built-in `fetch` (no curl dependency).
- `apps/api/docker-entrypoint.sh` -- `set -e`; `npx prisma migrate deploy`;
  `exec node dist/src/main.js`. Does NOT seed automatically.
- `apps/web/Dockerfile` -- multi-stage Next.js build.
  - `builder`: `pnpm install --frozen-lockfile --filter "@rezerval/web..."`,
    builds `@rezerval/shared`, then `next build` (Turbopack, default in
    Next 16) with `NEXT_PUBLIC_API_ORIGIN` set as an `ARG`/`ENV` before the
    build step (it's inlined into the client bundle).
  - `runtime` (node:20-slim, non-root `nextjs` user): copies
    `.next/standalone` + `.next/static` + `public/` (standalone output
    doesn't include the latter two). `CMD node server.js`. `HEALTHCHECK`
    against `/`.
- `apps/web/next.config.ts` -- added `output: "standalone"` (was absent).
- `docker-compose.yml` -- extended in place; `db`/`redis` service
  names/ports/volume names UNCHANGED. Added:
  - `pg_isready`/`redis-cli ping` healthchecks on `db`/`redis`.
  - `api`: `depends_on: {db: service_healthy, redis: service_healthy}`,
    `DATABASE_URL`/`REDIS_URL` hardcoded to the compose network
    (`db:5432`/`redis:6379` -- see rationale below), everything else via
    `${VAR:-default}` from `.env`, `FIN_ENCRYPTION_KEY` required
    (`${FIN_ENCRYPTION_KEY:?...}` -- `docker compose config` fails fast with
    a clear message if unset), `rezerval_storage:/app/storage` volume, port
    `${API_PORT:-3001}`.
  - `web`: `build.args.NEXT_PUBLIC_API_ORIGIN`, `depends_on: {api:
    service_healthy}`, port 3000.
  - New volume `rezerval_storage` (alongside the existing
    `rezerval_db_data`).
- `.dockerignore` (root) -- excludes `node_modules`, build outputs
  (`dist`/`.next`/`.turbo`), `storage`, `.env*`, `.git`, docs, etc.
- `.env.example` (root, extended) -- full var reference for `docker compose
  up`, with a comment explaining `DATABASE_URL`/`REDIS_URL` are
  intentionally NOT here (see rationale below).
- `DEPLOYMENT.md` -- quickstart, service table, env table, volume/backup
  (`pg_dump`) notes, rebuild commands, known trade-offs.

## Bug fix required to make this work at all

`apps/api/prisma/migrations/20260722050449_subscription_updated_at/migration.sql`
contained the **same** `ALTER TABLE "Subscription" ADD COLUMN "updatedAt"
...` statement **twice** (a clean backfill-and-drop-default version, then a
second bare duplicate). The file's own comment explains why: it was written
to match a *shared dev Postgres instance* where a concurrent worktree had
already applied the column change directly, and the intent was for `prisma
migrate resolve --applied` to just record it. But the file as committed
still runs live SQL on `migrate deploy`, so on a truly fresh database (a
mandatory Docker Compose target) the first statement adds the column, the
second then fails with `ERROR: column "updatedAt" of relation "Subscription"
already exists` (Prisma error P3018), which then permanently blocks all
future `migrate deploy` calls against that database (P3009, "found failed
migrations"). Removed the duplicate second `ALTER TABLE` block. Fixed
migration verified to apply cleanly, in order, on a brand-new Postgres 16
container (see verification below). This is a one-line-of-reasoning,
minimal fix strictly necessary to satisfy the task's own requirement ("a
fresh clone + `.env` must yield a working stack") -- flagging prominently
since it touches a file outside my nominally-owned Docker/deploy surface.

## Decisions / trade-offs

1. **Playwright base image, changed mid-task.** Originally used
   `mcr.microsoft.com/playwright:v1.61.1-jammy` (pinned to the installed
   `playwright` npm version) as the runtime base, per the task's primary
   suggestion. In this environment, pulling that image measured ~400KB/s
   from `mcr.microsoft.com` (confirmed via direct blob `curl`) -- at that
   rate a multi-GB image is hours, not minutes. Pivoted to the task's own
   sanctioned fallback: `node:20-slim` + apt-installed Chromium runtime
   libs (Playwright's documented Debian/Ubuntu dependency list) + `npx
   playwright install chromium` (which pulls only the ~300MB browser
   binary from Playwright's own CDN, confirmed fast: ~30s). Verified
   end-to-end: `chromium.launch()` + `page.pdf()` produces a real PDF both
   in a standalone test container and inside the actual deployed `api`
   container (see verification below), writing to the mounted
   `rezerval_storage` volume. If your network reaches `mcr.microsoft.com`
   at reasonable speed, swapping the runtime `FROM` line back to the
   official Playwright image is a fine, arguably more correct, alternative
   -- noted in `DEPLOYMENT.md`.
2. **Full `node_modules` (incl. devDependencies) shipped in the `api`
   runtime image**, not a pruned/prod-only install. `prisma` (CLI) and
   `ts-node` are `devDependencies` in `apps/api/package.json`, but the
   entrypoint needs `prisma migrate deploy` and the documented manual
   `prisma db seed` needs `ts-node` -- both at runtime. Rather than doing a
   second, separately-hoisted `--prod` install (risking pnpm
   symlink/hoisting mismatches against the already-built `dist`) or moving
   `prisma`/`ts-node` into `dependencies` (a `package.json` edit outside my
   remit), the whole `node_modules` produced by the filtered build-stage
   install is copied wholesale into the runtime stage. Trades image size
   for correctness/simplicity; documented in `DEPLOYMENT.md`.
3. **`DATABASE_URL`/`REDIS_URL` hardcoded in `docker-compose.yml`**, not
   sourced from `.env`. The existing root `.env.example` (predates this
   task) sets both to `localhost` -- correct for the *existing*
   non-Docker dev flow (host-run `pnpm dev` against compose's `db`/`redis`
   with their ports published to localhost). If the `api` service pulled
   the same var from `.env`, that `localhost` value would silently break
   container-to-container networking (the API container can't reach
   `db`/`redis` via `localhost`). Fixed these two vars to the compose
   network topology (`db:5432`, `redis:6379`) instead, and documented why
   they're absent from `.env.example`.
4. **`nest build` output path is `dist/src/main.js`, not `dist/main.js`**
   (contradicts `apps/api/package.json`'s own unused `start:prod` script,
   which says `node dist/main`). `tsconfig.build.json` doesn't exclude
   `prisma/`, so TypeScript's inferred `rootDir` spans both `src/` and
   `prisma/`, and `dist/` mirrors that (`dist/src/**`, `dist/prisma/**`).
   Verified empirically by building the image and inspecting `dist/`;
   entrypoint uses the correct path with a comment explaining the
   discrepancy.
5. **`pnpm install --filter "@rezerval/api..."` / `"@rezerval/web..."`**
   (not a plain workspace-wide install) in each Dockerfile's builder stage
   -- installs only the target app + its workspace deps (`@rezerval/shared`),
   not the other app, keeping build-stage `node_modules` smaller and
   builds faster. Each Dockerfile still copies both `apps/api/package.json`
   and `apps/web/package.json` (as bare manifests) alongside the root
   workspace files, since pnpm needs every workspace member's `package.json`
   present to reconcile against `pnpm-lock.yaml` even when filtering.
6. **Docker daemon on this host had `5432`/`6379`/`3000`/`3001` already
   bound** by other running containers/processes from parallel
   work/worktrees on the same machine (`booking-db-1`, `booking-redis-1`,
   plus host `node` dev servers). Verification below used a scratch-only
   compose override (`docker-compose.verify-override.yml`, NOT committed,
   lived under the session scratchpad) remapping host ports to
   15432/16379/13001/13000 with the compose-spec `!override` YAML tag
   (plain merge of `ports:` lists across `-f` files is additive, not a
   replace, which is not obvious/documented clearly and cost real
   debugging time). The actual committed `docker-compose.yml` still
   publishes 5432/6379/3001/3000 exactly as before, per the task's "keep
   ports unchanged" constraint -- confirmed via `docker compose config`
   that the base file alone produces exactly those bindings.

## Verification (actual output)

### Builder stage sanity (before runtime stage existed)

```
$ docker build --target builder -f apps/api/Dockerfile -t rezerval-api-builder-test .
...
#19 [builder 15/15] RUN pnpm --filter @rezerval/api build
#19 DONE 2.7s
...
Image built successfully.

$ docker run --rm ... node dist/src/main.js   (with dummy DB/Redis env)
[Nest] Starting Nest application...
[Nest] ConfigModule / PrismaModule / HtmlToPdfModule / AppModule / BullModule /
       AuditModule / RedisModule / UsersModule / NotificationsModule /
       BusinessesModule / ServicesModule / StaffModule / AuthModule /
       PaymentsModule / AdminModule / ReportsModule / BookingsModule /
       BillingModule dependencies initialized
[RoutesResolver] HealthController {/api/v1/health}: ...
... (full route table mapped, no errors)
```
Confirms no ESM/CJS interop issue between `@rezerval/api` (CJS) and
`@rezerval/shared` (ESM via tsup) at actual runtime.

### Playwright/Chromium, standalone

```
$ docker run --rm ... node -e "chromium.launch() -> page.pdf()"
PDF bytes: 5109
```
(after `apt-get install` of the Chromium runtime lib list + `npx playwright
install chromium`, confirming the node:20-slim approach works before
committing to it as the Dockerfile's runtime base).

### Full stack, fresh volumes, from the actual `docker-compose.yml` + this override only for ports

```
$ docker compose -f docker-compose.yml -f <scratch-port-override>.yml up -d
...
Container ...-db-1     Healthy
Container ...-redis-1  Healthy
Container ...-api-1    Healthy
Container ...-web-1    Healthy

$ docker compose ps
NAME                    STATUS                    PORTS
...-api-1    Up 17 seconds (healthy)   0.0.0.0:13001->3001/tcp
...-db-1     Up 22 seconds (healthy)   0.0.0.0:15432->5432/tcp
...-redis-1  Up 22 seconds (healthy)   0.0.0.0:16379->6379/tcp
...-web-1    Up 11 seconds (healthy)   0.0.0.0:13000->3000/tcp

$ curl http://localhost:13001/api/v1/health
{"status":"ok"}                                          -> HTTP 200

$ curl http://localhost:13000/          -> HTTP 307 (locale redirect, expected -- next-intl)
$ curl http://localhost:13000/az        -> HTTP 200

$ docker compose logs api | grep -i migration
3 migrations found in prisma/migrations
Applying migration `20260721080832_init`
Applying migration `20260721122308_business_owner_unique`
Applying migration `20260722050449_subscription_updated_at`
All migrations have been successfully applied.
```
(This is on the FIXED migration file -- the original, unpatched file
reproducibly failed here with P3018/P3009 on every fresh-volume run, see
"Bug fix" above.)

### Seed + PDF-generation-in-container (chosen over the full authenticated
queue-based `/reports/pdf` HTTP endpoint, which requires seeding a
booking/subscription/billing cycle to have real invoice data -- judged too
heavy for this verification; the direct Chromium exercise below proves the
same underlying risk -- PDF rendering inside the shipped image -- with much
less setup):

```
$ docker compose exec -T api npx prisma db seed
Running seed command `ts-node --transpile-only prisma/seed.ts` ...
Seed complete.
🌱  The seed command has been executed.

$ docker compose exec -T api node -e "chromium.launch() -> page.pdf() -> writeFileSync('/app/storage/smoke-test.pdf', buf)"
PDF written, bytes: 13613

$ docker compose exec -T api ls -la /app/storage/
-rw-r--r-- 1 root root 13613 ... smoke-test.pdf
```
Confirms: seed script works in the deployed image (needed the
`tsconfig.base.json` fix -- see below), Chromium/Playwright PDF rendering
works in the deployed image, and the `rezerval_storage` volume mount is
writable and persists files.

### Auth sanity

```
$ curl -X POST .../api/v1/auth/login -d '{"email":"owner@rezerval.az","password":"owner1234!"}'
{"user":{"id":"...","email":"owner@rezerval.az",...}}   -> HTTP 200
```
Seeded demo owner login works end-to-end through the containerized API +
Postgres.

### Bug found & fixed during verification (Docker-file-side, not app-side)

`apps/api/Dockerfile`'s runtime stage initially copied only
`package.json`/`pnpm-lock.yaml`/`pnpm-workspace.yaml` from the builder into
`/app`, omitting `tsconfig.base.json`. `apps/api/tsconfig.json` extends
`../../tsconfig.base.json`, which `ts-node` (used by the documented `prisma
db seed` command) resolves relative to `/app/apps/api` -- i.e.
`/app/tsconfig.base.json` -- which didn't exist, so `prisma db seed` failed
with `TS5083: Cannot read file '/app/tsconfig.base.json'`. Fixed by adding
`tsconfig.base.json` to that `COPY`. Confirmed fixed by re-running the seed
command successfully post-rebuild (see above).

### Cleanup

All test containers/volumes/images removed after verification
(`docker compose down -v`); the scratch port-override compose file and
`.env` used only for local verification were not committed (`.env` is
already root-gitignored; the override lived entirely under the session's
`/private/tmp` scratchpad).

## Image sizes

```
agent-afcf20d836007032d-api:latest   2.71GB
agent-afcf20d836007032d-web:latest   398MB
```
`api` is large primarily because of (a) a full Chromium + headless-shell +
ffmpeg install (~300-400MB) and (b) shipping full `node_modules` including
devDependencies (see trade-off #2 above). `web`'s size is in line with a
typical Next.js `standalone` output image.

## Concerns / follow-ups for a real maintainer

- Consider moving `prisma` and `ts-node` from `apps/api/package.json`'s
  `devDependencies` to `dependencies` (or accept a documented manual `pnpm
  add` step at deploy time) to enable a genuinely pruned prod-only
  `node_modules` in the runtime image and shrink it meaningfully.
- If this is ever deployed somewhere `mcr.microsoft.com` is fast, switching
  `apps/api/Dockerfile`'s runtime `FROM` back to the official Playwright
  image is a one-line, more version-guaranteed alternative to the current
  apt+CDN approach -- both are noted in `DEPLOYMENT.md`.
- `apps/api/package.json`'s `start:prod` script (`node dist/main`) is
  stale/wrong given the actual `dist/src/main.js` output path; worth fixing
  at the source (out of scope here -- Docker only reads the corrected path
  directly, doesn't touch that script).
- The migration-file bug fix (duplicate `ALTER TABLE`) should be
  double-checked against whatever "shared dev Postgres instance" state the
  comment referenced, in case that environment now has a *literal*
  duplicate-add-column history that this change could conflict with going
  forward -- unlikely (the second statement was dead code on any fresh
  apply) but worth a second pair of eyes given it touches migration history.
