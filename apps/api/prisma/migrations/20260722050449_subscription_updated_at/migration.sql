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
