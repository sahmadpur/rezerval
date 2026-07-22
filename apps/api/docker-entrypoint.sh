#!/bin/sh
# Container entrypoint for the API service.
#
# Runs pending Prisma migrations against DATABASE_URL, then starts the Nest
# app (BullMQ workers run in-process inside it -- no separate worker
# process/service to start). Deliberately does NOT run `prisma db seed`:
# seeding is a one-off, idempotent-but-opinionated operation (creates a demo
# admin/owner/etc.) left to be run manually when wanted --
# see DEPLOYMENT.md ("docker compose exec api npx prisma db seed").
set -e

echo "[entrypoint] Running \`prisma migrate deploy\`..."
npx prisma migrate deploy

# NOTE: the compiled entry point is `dist/src/main.js`, not `dist/main.js`
# (package.json's own `start:prod` script says `node dist/main`, but that's
# stale/unused -- `nest build`'s inferred TS rootDir spans both `src/` and
# `prisma/`, so `dist/` mirrors that: `dist/src/**` + `dist/prisma/**`.
# Verified against the actual build output, not assumed).
echo "[entrypoint] Starting API (node dist/src/main.js)..."
exec node dist/src/main.js
