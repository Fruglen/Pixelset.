-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "buttonLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "buttonUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "coverImageUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "CampaignSend" ADD COLUMN     "openedAt" TIMESTAMP(3),
ADD COLUMN     "opens" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "token" TEXT,
ADD COLUMN     "unsubscribedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Collection" ADD COLUMN     "assistCards" TEXT NOT NULL DEFAULT 'fullscreen,favorites,downloads,store,share',
ADD COLUMN     "clientCanHide" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "customAccent" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "customBg" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "customText" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "downloadAllowedEmails" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "downloadCapTotal" INTEGER,
ADD COLUMN     "duplicatedFromId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "emailSingle" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "expiryOwnerNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "expiryReminderDays2" INTEGER,
ADD COLUMN     "expiryReminderDays3" INTEGER,
ADD COLUMN     "expiryReminderIncludePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "expiryReminderIncludePin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "expiryReminderText" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "expiryRemindersSent" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "favoriteLimit" INTEGER,
ADD COLUMN     "pinSingle" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showFilenames" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "signupPopup" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "signupPopupDelay" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "singleSize" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tags" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "FavoriteList" ADD COLUMN     "instructions" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "isPreset" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "presetId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "shareToken" TEXT;

-- AlterTable
ALTER TABLE "Folder" ADD COLUMN     "password" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "showOnHomepage" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sortBy" TEXT NOT NULL DEFAULT 'name';

-- AlterTable
ALTER TABLE "MobileApp" ADD COLUMN     "colorMode" TEXT NOT NULL DEFAULT 'light',
ADD COLUMN     "coverPhotoId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "coverStyle" TEXT NOT NULL DEFAULT 'full',
ADD COLUMN     "ctaLabel" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "ctaUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "facebook" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "gridLayout" TEXT NOT NULL DEFAULT 'vertical',
ADD COLUMN     "instagram" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "logoUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "photoIds" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "showLogo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "theme" TEXT NOT NULL DEFAULT 'echo',
ADD COLUMN     "tiktok" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "websiteUrl" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Photo" ADD COLUMN     "capturedAt" TIMESTAMP(3),
ADD COLUMN     "embedUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "hiddenAt" TIMESTAMP(3),
ADD COLUMN     "hiddenByClient" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "playbackUrl" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "posterTime" DOUBLE PRECISION,
ADD COLUMN     "replacedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PhotoSet" ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "downloadEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "galleryHomePassword" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "galleryHomeShow" TEXT NOT NULL DEFAULT 'about,email,phone,website,social',
ADD COLUMN     "galleryHomeSort" TEXT NOT NULL DEFAULT 'newest',
ADD COLUMN     "galleryMenuCollapsed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "previewSharpen" TEXT NOT NULL DEFAULT 'standard',
ADD COLUMN     "signupEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "signupMessage" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "signupSlug" TEXT,
ADD COLUMN     "signupTitle" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "Subscriber" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'SIGNUP_PAGE',
    "collectionIds" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'SUBSCRIBED',
    "unsubscribedAt" TIMESTAMP(3),
    "cleanedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscriber_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subscriber_userId_email_key" ON "Subscriber"("userId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignSend_token_key" ON "CampaignSend"("token");

-- CreateIndex
CREATE UNIQUE INDEX "FavoriteList_shareToken_key" ON "FavoriteList"("shareToken");

-- CreateIndex
CREATE UNIQUE INDEX "User_signupSlug_key" ON "User"("signupSlug");

-- AddForeignKey
ALTER TABLE "Subscriber" ADD CONSTRAINT "Subscriber_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Storage metering: kilobytes per item (fileSize is a 32-bit int and cannot hold a 4 GB film)
ALTER TABLE "Photo" ADD COLUMN "storageKb" INTEGER NOT NULL DEFAULT 0;
UPDATE "Photo" SET "storageKb" = CEIL("fileSize" / 1024.0) WHERE "fileSize" IS NOT NULL;
