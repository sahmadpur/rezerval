-- AlterTable
-- Adds `updatedAt` to `Subscription` (matches `@updatedAt` in schema.prisma).
-- NB: this migration name/timestamp mirrors one already applied directly
-- against the shared dev Postgres instance by a concurrent worktree (this
-- is a shared-DB dev environment -- see setup notes); this file exists so
-- this worktree's local migration history/tooling matches that reality
-- (`prisma migrate resolve --applied` records it without re-running SQL
-- against the already-altered table) rather than to apply anything new
-- here.
ALTER TABLE "Subscription" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
