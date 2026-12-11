-- AlterTable
ALTER TABLE "BlogPost" ADD COLUMN IF NOT EXISTS     "category" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "tags" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "SiteMessage" ADD COLUMN IF NOT EXISTS     "fields" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "optIn" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SitePage" ADD COLUMN IF NOT EXISTS     "deletedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS     "options" TEXT NOT NULL DEFAULT '{}',
ADD COLUMN IF NOT EXISTS     "parentId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Website" ADD COLUMN IF NOT EXISTS     "activeDraftId" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS     "siteOptions" TEXT NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE IF NOT EXISTS "SiteTrashItem" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BLOCK',
    "pageId" TEXT NOT NULL DEFAULT '',
    "pageTitle" TEXT NOT NULL DEFAULT '',
    "data" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteTrashItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SiteDraft" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "snapshot" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SitePageView" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "referrer" TEXT NOT NULL DEFAULT '',
    "visitor" TEXT NOT NULL,
    "device" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SitePageView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BioLinkPage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "bio" TEXT NOT NULL DEFAULT '',
    "avatarUrl" TEXT NOT NULL DEFAULT '',
    "theme" TEXT NOT NULL DEFAULT 'light',
    "buttonStyle" TEXT NOT NULL DEFAULT 'pill',
    "links" TEXT NOT NULL DEFAULT '[]',
    "socials" TEXT NOT NULL DEFAULT '{}',
    "published" BOOLEAN NOT NULL DEFAULT true,
    "views" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BioLinkPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SiteTrashItem_websiteId_createdAt_idx" ON "SiteTrashItem"("websiteId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SiteDraft_websiteId_idx" ON "SiteDraft"("websiteId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SitePageView_websiteId_createdAt_idx" ON "SitePageView"("websiteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BioLinkPage_userId_key" ON "BioLinkPage"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BioLinkPage_slug_key" ON "BioLinkPage"("slug");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SiteTrashItem_websiteId_fkey') THEN
    ALTER TABLE "SiteTrashItem" ADD CONSTRAINT "SiteTrashItem_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SiteDraft_websiteId_fkey') THEN
    ALTER TABLE "SiteDraft" ADD CONSTRAINT "SiteDraft_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SitePageView_websiteId_fkey') THEN
    ALTER TABLE "SitePageView" ADD CONSTRAINT "SitePageView_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

