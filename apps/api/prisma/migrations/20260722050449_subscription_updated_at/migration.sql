/*
  Warnings:

  - Added the required column `updatedAt` to the `Subscription` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
-- Backfills existing rows with the current timestamp (Prisma's `@updatedAt`
-- is maintained by the client on writes, not a DB trigger/default, so this
-- default only matters for this one-time backfill).
ALTER TABLE "Subscription" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Subscription" ALTER COLUMN "updatedAt" DROP DEFAULT;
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
