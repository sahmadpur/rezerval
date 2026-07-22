# apps/web/Dockerfile
#
# Multi-stage build for the Next.js (App Router, Turbopack) web app, built as
# part of the RezervAl pnpm/turborepo monorepo. Build context is the REPO
# ROOT (see docker-compose.yml: `build.context: .`, `build.dockerfile:
# apps/web/Dockerfile`) so this file can reach `packages/shared`.
#
# `NEXT_PUBLIC_API_ORIGIN` is a Next.js public env var: it gets inlined into
# the client JS bundle at BUILD time, not read at container start. Changing
# it therefore requires rebuilding this image (`docker compose build web` or
# `docker compose up -d --build web`) -- setting it in `.env`/compose
# `environment:` alone does nothing for already-built images. Default below
# matches local dev (`apps/web/.env.example`).

# ---- deps + build -----------------------------------------------------------
FROM node:20-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /repo

# Install only @rezerval/web + its workspace deps (@rezerval/shared) --
# copying just the manifests first keeps this layer cached across source
# changes that don't touch dependencies.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN pnpm install --frozen-lockfile --filter "@rezerval/web..."

COPY packages/shared packages/shared
COPY apps/web apps/web

RUN pnpm --filter @rezerval/shared build

# Inlined into the client bundle by `next build` -- see header comment.
ARG NEXT_PUBLIC_API_ORIGIN=http://localhost:3001
ENV NEXT_PUBLIC_API_ORIGIN=${NEXT_PUBLIC_API_ORIGIN}
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter @rezerval/web build

# ---- runtime ------------------------------------------------------------
# `output: "standalone"` (apps/web/next.config.ts) produces a pruned,
# self-contained server under `.next/standalone` -- no node_modules copy or
# pnpm needed at runtime, just Node + the traced files.
FROM node:20-slim AS runtime

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

WORKDIR /app

# Monorepo standalone output preserves the workspace layout rooted at the
# repo root (apps/web/server.js, plus a pruned top-level node_modules that
# includes the built @rezerval/shared package). Static assets and `public/`
# are NOT included in `standalone` by design and must be copied in
# separately.
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/public ./apps/web/public

WORKDIR /app/apps/web
USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
