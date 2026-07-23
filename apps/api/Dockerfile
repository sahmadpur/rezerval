# apps/api/Dockerfile
#
# Multi-stage build for the NestJS API (BullMQ workers run in-process --
# there is no separate worker binary/service). Build context is the REPO
# ROOT (see docker-compose.yml: `build.context: .`, `build.dockerfile:
# apps/api/Dockerfile`) so this file can reach `packages/shared`.

# ---- deps + build -----------------------------------------------------------
FROM node:20-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

# python3/make/g++: fallback toolchain in case argon2's prebuilt native
# binary doesn't match this platform/Node ABI and it has to compile from
# source during `pnpm install`. openssl: required by the Prisma engines.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /repo

# Install only @rezerval/api + its workspace deps (@rezerval/shared) --
# copying just the manifests first keeps this layer cached across source
# changes that don't touch dependencies. Prisma's `postinstall` needs the
# schema present to run `prisma generate` automatically, so the schema is
# copied ahead of the full `apps/api` source too.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/api/prisma apps/api/prisma
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN pnpm install --frozen-lockfile --filter "@rezerval/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @rezerval/shared build
RUN pnpm --filter @rezerval/api exec prisma generate
RUN pnpm --filter @rezerval/api build

# ---- runtime ------------------------------------------------------------
# Playwright needs a real Chromium + its OS-level dependencies (fonts,
# codecs, etc.) for `HtmlToPdfService` (invoice + report PDF rendering).
#
# Originally tried `FROM mcr.microsoft.com/playwright:v1.61.1-jammy` (the
# official image, prebuilt with a matching browser) -- correctness-wise the
# right call, but in practice pulling it here was ~400KB/s from
# mcr.microsoft.com (hours, not minutes, for a multi-GB image), which made
# it a non-starter. Falling back to the explicitly-sanctioned alternative:
# a slim Node base, apt-installed Chromium runtime libs (Playwright's own
# documented dependency list for Debian/Ubuntu), and
# `npx playwright install chromium` to fetch just the browser binary from
# Playwright's own CDN, which -- unlike mcr.microsoft.com in this
# environment -- was fast. Verified end-to-end (see DEPLOYMENT.md): Chromium
# launches and renders a real PDF in this image.
FROM node:20-slim AS runtime

ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libnspr4 libnss3 libatk1.0-0 libatk-bridge2.0-0 \
    libdbus-1-3 libcups2 libxcb1 libxkbcommon0 libasound2 libgbm1 \
    libx11-6 libxext6 libcairo2 libpango-1.0-0 libxcomposite1 \
    libxdamage1 libxfixes3 libxrandr2 libatspi2.0-0 ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Workspace layout is preserved (see below), so imports of `@rezerval/shared`
# resolve via the pnpm-managed node_modules copied in wholesale from the
# builder stage. This intentionally includes devDependencies (not just
# production ones) so `prisma` (CLI, for `migrate deploy` in the entrypoint
# and the documented manual `prisma db seed`) and `ts-node` (which the seed
# script needs) are available at runtime without a second, separately
# hoisted install -- see DEPLOYMENT.md for the size/simplicity trade-off.
WORKDIR /app

COPY --from=builder /repo/package.json /repo/pnpm-lock.yaml /repo/pnpm-workspace.yaml /repo/tsconfig.base.json ./
COPY --from=builder /repo/node_modules ./node_modules
COPY --from=builder /repo/packages/shared ./packages/shared

# pnpm keeps the `playwright` CLI bin inside apps/api's OWN node_modules
# (not hoisted to the repo-root one above), so that's the one dependency
# from `apps/api` this needs -- copied on its own, deliberately BEFORE the
# full `apps/api` source copy below. That keeps this layer's cache key tied
# to `apps/api/node_modules` (i.e. the Playwright version pinned in
# apps/api/package.json), not application source, so ordinary code-only
# rebuilds reuse the cached Chromium download instead of re-fetching
# ~100+MB every deploy; only an actual dependency bump invalidates it.
#
# Fixed, known path so it survives independently of any future node_modules
# changes; matches whatever Chromium build `playwright-core@1.61.1` (pinned
# via apps/api/package.json's `playwright` dependency) expects.
COPY --from=builder /repo/apps/api/node_modules ./apps/api/node_modules
ENV PLAYWRIGHT_BROWSERS_PATH=/app/.ms-playwright
RUN cd apps/api && npx playwright install chromium

COPY --from=builder /repo/apps/api ./apps/api

WORKDIR /app/apps/api
RUN chmod +x ./docker-entrypoint.sh

ENV STORAGE_DIR=/app/storage
RUN mkdir -p /app/storage

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3001)+'/api/v1/health').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["./docker-entrypoint.sh"]
