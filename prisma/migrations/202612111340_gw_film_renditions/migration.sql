-- AlterTable
ALTER TABLE "Photo" ADD COLUMN IF NOT EXISTS     "renditions" TEXT NOT NULL DEFAULT '';

