-- AlterTable
ALTER TABLE "Collection" ADD COLUMN     "salesEmails" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "salesEmailsSent" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD';

